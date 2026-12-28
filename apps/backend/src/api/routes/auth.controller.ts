import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { TurnstileGuard } from '@gitroom/nestjs-libraries/security/turnstile.guard';
import { DisposableEmailGuard } from '@gitroom/nestjs-libraries/security/disposable-email.guard';
import { Response, Request } from 'express';

import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { ForgotReturnPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot-return.password.dto';
import { ForgotPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot.password.dto';
import { ResendActivationDto } from '@gitroom/nestjs-libraries/dtos/auth/resend-activation.dto';
import { ApiTags } from '@nestjs/swagger';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import {
  setAuth,
  setDeviceCookie,
  setTrustCookie,
} from '@gitroom/backend/services/auth/auth.middleware';
import {
  LoginOutcome,
  SessionMeta,
} from '@gitroom/backend/services/auth/auth.service';
import { countryFromHeaders } from '@gitroom/helpers/auth/two.factor';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { ClientIp } from '@gitroom/nestjs-libraries/user/client.ip';
import { UserAgent } from '@gitroom/nestjs-libraries/user/user.agent';
import { Provider } from '@prisma/client';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import * as Sentry from '@sentry/nestjs';
import { MobileService } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.service';
import { safeNextPath } from '@gitroom/helpers/utils/mobile.app';
import {
  clearMobileMarker,
  setMobileMarker,
} from '@gitroom/backend/services/auth/mobile.marker';
import { FarcasterProvider } from '@gitroom/nestjs-libraries/integrations/social/farcaster.provider';

// The public mobile hand-off endpoints only answer a JSON request that carries
// x-vgh-mobile: 1. A cross-site page cannot send that header without a CORS
// preflight (which only our own origins pass), and an HTML form cannot send
// JSON. Refused before the code is touched, so it is not burned.
export const requireMobileJson = (req: Request) => {
  const type = String(req.headers?.['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (type !== 'application/json' || req.headers?.['x-vgh-mobile'] !== '1') {
    throw new HttpException('bad_request', 400);
  }
};

@ApiTags('Auth')
@Controller('/auth')
export class AuthController {
  constructor(
    private _authService: AuthService,
    private _emailService: EmailService,
    private _mobileService: MobileService
  ) {}

  // what the sign-in logic needs to know about the request
  private meta(req: Request, ip: string, userAgent: string): SessionMeta {
    return {
      ip,
      userAgent,
      country: countryFromHeaders(req.headers),
      cookies: req.cookies || {},
    };
  }

  // sign-in is complete: the session cookie, plus the device / trust cookies
  private finish(response: Response, outcome: LoginOutcome) {
    setAuth(response, outcome.jwt!);
    if (outcome.deviceId) {
      setDeviceCookie(response, outcome.deviceId);
    }
    if (outcome.trustToken) {
      setTrustCookie(response, outcome.trustToken);
    }
  }

  // the second factor is still owed: no session, a short-lived challenge
  private challengeReply(response: Response, outcome: LoginOutcome) {
    return response.status(200).json({
      twoFactor: true,
      challenge: outcome.challenge!.token,
      methods: outcome.challenge!.methods,
    });
  }

  @Get('/can-register')
  async canRegister() {
    return {
      register: await this._authService.canRegister(Provider.LOCAL as string),
    };
  }

  // sign-up abuse: 5 accounts an hour per address
  @UseGuards(ThrottlerRealIpGuard, DisposableEmailGuard, TurnstileGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('/register')
  async register(
    @Req() req: Request,
    @Body() body: CreateOrgUserDto,
    @Res({ passthrough: false }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    try {
      const getOrgFromCookie = this._authService.getOrgFromCookie(
        req?.cookies?.org
      );

      const outcome = await this._authService.routeAuth(
        body.provider,
        body,
        ip,
        userAgent,
        getOrgFromCookie,
        this.meta(req, ip, userAgent)
      );

      if (outcome.challenge) {
        // an existing account with 2FA: sign-up is not the way in
        response.status(400).send('Account already exists. Please sign in.');
        return;
      }
      const { addedOrg } = outcome;

      const activationRequired =
        body.provider === 'LOCAL' && this._emailService.hasProvider();

      if (activationRequired) {
        response.header('activate', 'true');
        response.status(200).json({ activate: true });
        return;
      }

      this.finish(response, outcome);

      if (typeof addedOrg !== 'boolean' && addedOrg?.organizationId) {
        response.cookie('showorg', addedOrg.organizationId, {
          domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
          ...(!process.env.NOT_SECURED
            ? {
                secure: true,
                httpOnly: true,
                sameSite: 'lax',
              }
            : {}),
          expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
        });

        if (process.env.NOT_SECURED) {
          response.header('showorg', addedOrg.organizationId);
        }
      }

      Sentry.metrics.count('new_user', 1);
      response.header('onboarding', 'true');
      response.status(200).json({
        register: true,
      });
    } catch (e: any) {
      response.status(400).send(e.message);
    }
  }

  // credential stuffing: 10 attempts per 15 minutes per address
  @UseGuards(ThrottlerRealIpGuard, TurnstileGuard)
  @Throttle({ default: { limit: 10, ttl: 900000 } })
  @Post('/login')
  async login(
    @Req() req: Request,
    @Body() body: LoginUserDto,
    @Res({ passthrough: false }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    try {
      const getOrgFromCookie = this._authService.getOrgFromCookie(
        req?.cookies?.org
      );

      const outcome = await this._authService.routeAuth(
        body.provider,
        body,
        ip,
        userAgent,
        getOrgFromCookie,
        this.meta(req, ip, userAgent)
      );

      if (outcome.challenge) {
        return this.challengeReply(response, outcome);
      }
      const { addedOrg } = outcome;

      this.finish(response, outcome);

      if (typeof addedOrg !== 'boolean' && addedOrg?.organizationId) {
        response.cookie('showorg', addedOrg.organizationId, {
          domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
          ...(!process.env.NOT_SECURED
            ? {
                secure: true,
                httpOnly: true,
                sameSite: 'lax',
              }
            : {}),
          expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
        });

        if (process.env.NOT_SECURED) {
          response.header('showorg', addedOrg.organizationId);
        }
      }

      response.header('reload', 'true');
      response.status(200).json({
        login: true,
      });
    } catch (e: any) {
      response.status(400).send(e.message);
    }
  }

  // sends an email per call, so cap it per address
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('/forgot')
  async forgot(@Body() body: ForgotPasswordDto) {
    try {
      await this._authService.forgot(body.email);
      return {
        forgot: true,
      };
    } catch (e) {
      return {
        forgot: false,
      };
    }
  }

  // token guessing
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 20, ttl: 3600000 } })
  @Post('/forgot-return')
  async forgotReturn(@Body() body: ForgotReturnPasswordDto) {
    const reset = await this._authService.forgotReturn(body);
    return {
      reset: !!reset,
    };
  }

  private setShowOrg(response: Response, organizationId: string) {
    response.cookie('showorg', organizationId, {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      ...(!process.env.NOT_SECURED
        ? { secure: true, httpOnly: true, sameSite: 'lax' }
        : {}),
      expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
    });
    if (process.env.NOT_SECURED) {
      response.header('showorg', organizationId);
    }
  }

  // Starts the session for a redeemed hand-off and puts the person back in the
  // workspace they were in (only if they are still a member). False if the
  // account may not sign in.
  private async startHandoffSession(
    req: Request,
    response: Response,
    ip: string,
    userAgent: string,
    who: { userId: string; organizationId: string | null }
  ) {
    const session = await this._authService.startMobileSession(
      who.userId,
      this.meta(req, ip, userAgent)
    );
    if (!session?.jwt) {
      return false;
    }
    this.finish(response, session as LoginOutcome);
    const org = await this._mobileService.workspaceIfMember(
      who.userId,
      who.organizationId
    );
    if (org) {
      this.setShowOrg(response, org);
    }
    return true;
  }

  // Native app hand-off "login" (phone's browser to the app), public: trades a
  // one-time code plus the app's PKCE verifier for a normal login session.
  // POST with a JSON body only (never a link that signs a browser in), and
  // only with the x-vgh-mobile header (forces a CORS preflight cross-site).
  // A wrong verifier burns the code; a "connect" code is refused here.
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/mobile/redeem')
  async mobileRedeem(
    @Req() req: Request,
    @Body('code') code: string,
    @Body('verifier') verifier: string,
    @Res({ passthrough: true }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    requireMobileJson(req);
    response.setHeader('Cache-Control', 'no-store');
    let ok = false;
    try {
      const who = await this._mobileService.redeemLogin(code, verifier);
      ok =
        !!who &&
        (await this.startHandoffSession(req, response, ip, userAgent, who));
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      throw new HttpException('invalid_or_expired', 404);
    }
    // a normal sign-in is not part of a browser hand-off: no stale marker
    clearMobileMarker(response);
    return { ok: true };
  }

  // Native app hand-off "connect" (app to the phone's browser), public. The web
  // page /mobile/continue first asks who the code signs in (peek, nothing is
  // consumed), and only a tap on Continue consumes it.
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/mobile/peek')
  async mobilePeek(
    @Req() req: Request,
    @Body('code') code: string,
    @Res({ passthrough: true }) response: Response
  ) {
    requireMobileJson(req);
    response.setHeader('Cache-Control', 'no-store');
    let found: { email: string; workspace: string } | null = null;
    try {
      found = await this._mobileService.peekConnect(code);
    } catch (e) {
      found = null;
    }
    if (!found) {
      throw new HttpException('invalid_or_expired', 404);
    }
    return found;
  }

  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/mobile/continue')
  async mobileContinue(
    @Req() req: Request,
    @Body('code') code: string,
    @Body('next') next: string,
    @Res({ passthrough: true }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    requireMobileJson(req);
    response.setHeader('Cache-Control', 'no-store');
    let ok = false;
    try {
      const who = await this._mobileService.continueConnect(code);
      ok =
        !!who &&
        (await this.startHandoffSession(req, response, ip, userAgent, who));
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      throw new HttpException('invalid_or_expired', 404);
    }
    // the channel connect runs in this browser: when it finishes the web app
    // sends the phone back to the app (see /mobile/return)
    setMobileMarker(response, 'connect');
    return { next: safeNextPath(next) };
  }

  @Get('/oauth-mobile-callback')
  mobileCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Res({ passthrough: false }) response: Response
  ) {
    const scheme = process.env.MOBILE_APP_SCHEME || 'postiz://auth/callback';
    const params = new URLSearchParams();
    if (code) params.set('code', code);
    if (state) params.set('state', state);
    return response.redirect(302, `${scheme}?${params.toString()}`);
  }

  @Get('/oauth/:provider')
  async oauthLink(
    @Param('provider') provider: string,
    @Query() query: any,
    @Res({ passthrough: true }) response: Response
  ) {
    const state = `login-${makeSecureId(16)}`;
    response.cookie('oauth_state', state, {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
          }
        : {}),
      expires: new Date(Date.now() + 1000 * 60 * 10),
    });

    return this._authService.oauthLink(provider, { ...query, state });
  }

  // token guessing
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 20, ttl: 3600000 } })
  @Post('/activate')
  async activate(
    @Req() req: Request,
    @Body('code') code: string,
    @Body('datafast_visitor_id') datafast_visitor_id: string,
    @Res({ passthrough: false }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    const activate = await this._authService.activate(
      code,
      datafast_visitor_id,
      this.meta(req, ip, userAgent)
    );
    if (!activate) {
      return response.status(200).json({ can: false });
    }

    setAuth(response, activate);

    response.header('onboarding', 'true');

    return response.status(200).json({ can: true });
  }

  // sends an email per call, so cap it per address
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @Post('/resend-activation')
  async resendActivation(@Body() body: ResendActivationDto) {
    try {
      await this._authService.resendActivationEmail(body.email);
      return {
        success: true,
      };
    } catch (e: any) {
      return {
        success: false,
        message: e.message,
      };
    }
  }

  // public and creates a signer at Neynar per call, so cap it per client
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 3600000 } })
  @Post('/farcaster/signer')
  async farcasterSigner() {
    try {
      return await new FarcasterProvider().createSigner();
    } catch (err: any) {
      return { error: err.message || 'Failed to create signer' };
    }
  }

  // the modal polls every 2s for up to 10 minutes, so leave room for that
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 1000, ttl: 3600000 } })
  @Get('/farcaster/signer')
  async farcasterSignerStatus(@Query('signerUuid') signerUuid: string) {
    try {
      return await new FarcasterProvider().signerStatus(signerUuid);
    } catch (err: any) {
      return { error: err.message || 'Failed to check signer' };
    }
  }

  @Post('/oauth/:provider/redirect')
  oauthRedirect(
    @Param('provider') provider: string,
    @Body('code') code: string,
    @Body('state') state: string,
    @Res({ passthrough: false }) response: Response
  ) {
    if (!code) {
      return response.redirect(303, `${process.env.FRONTEND_URL}/auth/login`);
    }

    const params = new URLSearchParams();
    params.set('code', code);
    if (state) params.set('state', state);
    params.set('provider', provider.toUpperCase());
    return response.redirect(
      303,
      `${process.env.FRONTEND_URL}/auth?${params.toString()}`
    );
  }

  @Post('/oauth/:provider/exists')
  async oauthExists(
    @Req() req: Request,
    @Body('code') code: string,
    @Body('redirect_uri') redirect_uri: string,
    @Body('state') state: string,
    @Param('provider') provider: string,
    @Res({ passthrough: false }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    // a cross-site form post can spoof any body field, a json body cannot
    if (!req.headers['content-type']?.includes('application/json')) {
      return response.status(400).send('Invalid request');
    }

    const outcome = await this._authService.checkExists(
      provider,
      code,
      redirect_uri,
      state,
      req?.cookies?.oauth_state,
      this.meta(req, ip, userAgent)
    );

    if (outcome.token) {
      return response.json({ token: outcome.token });
    }

    // Google / GitHub / Apple / ... sign-in for a user with 2FA stops here
    if (outcome.challenge) {
      return this.challengeReply(response, outcome);
    }

    this.finish(response, outcome);

    response.header('reload', 'true');

    response.status(200).json({
      login: true,
    });
  }

  // ---- second step of sign-in (security phase B5a) ------------------------------
  // 5 wrong codes lock the user for 15 minutes (SecurityService); this is the
  // outer per-address cap on top of that.
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/2fa/verify')
  async twoFactorVerify(
    @Req() req: Request,
    @Body()
    body: {
      challenge: string;
      code?: string;
      recoveryCode?: string;
      trustDevice?: boolean;
    },
    @Res({ passthrough: false }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    const outcome = await this._authService.completeTwoFactor(
      String(body?.challenge || ''),
      {
        code: body?.code ? String(body.code) : undefined,
        recoveryCode: body?.recoveryCode ? String(body.recoveryCode) : undefined,
        trustDevice: !!body?.trustDevice,
      },
      this.meta(req, ip, userAgent)
    );
    this.finish(response, outcome);
    response.header('reload', 'true');
    return response.status(200).json({ login: true });
  }

  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/2fa/passkey/options')
  twoFactorPasskeyOptions(@Body('challenge') challenge: string) {
    return this._authService.twoFactorPasskeyOptions(String(challenge || ''));
  }

  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/2fa/passkey/verify')
  async twoFactorPasskeyVerify(
    @Req() req: Request,
    @Body()
    body: {
      challenge: string;
      challengeId: string;
      response: any;
      trustDevice?: boolean;
    },
    @Res({ passthrough: false }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    const outcome = await this._authService.completeTwoFactor(
      String(body?.challenge || ''),
      {
        passkey: { challengeId: body?.challengeId, response: body?.response },
        trustDevice: !!body?.trustDevice,
      },
      this.meta(req, ip, userAgent)
    );
    this.finish(response, outcome);
    response.header('reload', 'true');
    return response.status(200).json({ login: true });
  }

  // ---- password-less sign-in with a passkey ----------------------------------------
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/passkey/login/options')
  passkeyLoginOptions() {
    return this._authService.passkeyLoginOptions();
  }

  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 900000 } })
  @Post('/passkey/login/verify')
  async passkeyLoginVerify(
    @Req() req: Request,
    @Body() body: { challengeId: string; response: any },
    @Res({ passthrough: false }) response: Response,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string
  ) {
    const outcome = await this._authService.passkeyLogin(
      String(body?.challengeId || ''),
      body?.response,
      this.meta(req, ip, userAgent)
    );
    this.finish(response, outcome);
    response.header('reload', 'true');
    return response.status(200).json({ login: true });
  }

  // "This wasn't me" link of the new-device email
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('/secure-account')
  async secureAccount(@Body('token') token: string) {
    return { done: await this._authService.secureAccount(String(token || '')) };
  }
}
