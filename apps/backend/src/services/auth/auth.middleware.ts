import {
  AUTH_SESSION_MAX_AGE_MS,
  isPurposeToken,
  isSessionTokenRevoked,
} from '@gitroom/helpers/auth/purpose.tokens';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { User } from '@prisma/client';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import { HttpForbiddenException } from '@gitroom/nestjs-libraries/services/exception.filter';
import { MastraService } from '@gitroom/nestjs-libraries/chat/mastra.service';
import { setSentryUserContext } from '@gitroom/nestjs-libraries/sentry/initialize.sentry';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';
import { getClientIp } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import {
  ADMIN_PATHS,
  BLOCKED_ALLOWED_PATHS,
  countryFromHeaders,
  DEVICE_COOKIE,
  matchesAny,
  sessionKeyFor,
  stripSecurityFields,
  TRUST_COOKIE,
  TRUST_DEVICE_DAYS,
} from '@gitroom/helpers/auth/two.factor';
import { HttpException } from '@nestjs/common';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';

// The one place a login cookie is written (register, login, OAuth, activation
// all come through here). Cookie and JWT expire together.
export const setAuth = (res: Response, jwt: string) => {
  res.cookie('auth', jwt, {
    domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED
      ? {
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
        }
      : {}),
    expires: new Date(Date.now() + AUTH_SESSION_MAX_AGE_MS),
  });

  if (process.env.NOT_SECURED) {
    res.header('auth', jwt);
  }
};

const longLivedCookie = (res: Response, name: string, value: string, days: number) =>
  res.cookie(name, value, {
    domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED
      ? { secure: true, httpOnly: true, sameSite: 'lax' }
      : {}),
    expires: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
  });

// the browser's own id, so a sign-in from a browser we have not seen can be
// told apart (new-device email)
export const setDeviceCookie = (res: Response, id: string) =>
  longLivedCookie(res, DEVICE_COOKIE, id, 365);

// "trust this device for 30 days": a signed token bound to the user
export const setTrustCookie = (res: Response, token: string) =>
  longLivedCookie(res, TRUST_COOKIE, token, TRUST_DEVICE_DAYS);

export const removeAuth = (res: Response) => {
  res.cookie('auth', '', {
    domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED
      ? {
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
        }
      : {}),
    expires: new Date(0),
    maxAge: -1,
  });
  res.header('logout', 'true');
};

// The browser that asks for a channel connection keeps a cookie, stored with
// the connection state: when the platform sends another browser back, that one
// is asked before the channel is connected
export const connectBrowser = (req: Request, res: Response) => {
  const browser = req.cookies?.connect || makeSecureId(32);
  res.cookie('connect', browser, {
    domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED
      ? { secure: true, httpOnly: true, sameSite: 'lax' }
      : {}),
    expires: new Date(Date.now() + 1000 * 60 * 60),
  });
  return browser;
};

// the same origins main.ts lets through CORS with credentials
const allowedOriginHosts = () =>
  [process.env.FRONTEND_URL, process.env.MAIN_URL, process.env.CANVA_APP_ORIGIN]
    .filter(Boolean)
    .map((url) => {
      try {
        return new URL(url!).host;
      } catch (e) {
        return '';
      }
    })
    .filter(Boolean);

// CSRF: a cookie session may only be spent by our own pages, so a
// state-changing request that says where it came from must come from here.
// Header-authenticated calls (mobile app, NOT_SECURED) cannot be forged by a
// third-party page and are not checked; neither is a request with no Origin.
const isForeignOrigin = (req: Request) => {
  const origin = req.headers.origin;
  if (
    !origin ||
    req.headers.auth ||
    !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ) {
    return false;
  }

  try {
    return !allowedOriginHosts().includes(new URL(origin).host);
  } catch (e) {
    // "null" or anything unparseable is not one of our pages
    return true;
  }
};

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private _organizationService: OrganizationService,
    private _userService: UsersService,
    private _securityService: SecurityService
  ) {}
  async use(req: Request, res: Response, next: NextFunction) {
    const auth = req.headers.auth || req.cookies.auth;
    if (!auth) {
      throw new HttpForbiddenException();
    }
    if (isForeignOrigin(req)) {
      throw new HttpForbiddenException();
    }
    try {
      // Verify the JWT signature only. Never trust authorization-relevant
      // claims (id, isSuperAdmin, activated) from the token body — always
      // re-resolve the user from the database using the id.
      const payload = AuthService.verifyJWT(auth) as User | null;
      const orgHeader = req.cookies.showorg || req.headers.showorg;

      // ViralGenHub: emailed activation / reset tokens are never sessions.
      if (!payload?.id || isPurposeToken(payload)) {
        throw new HttpForbiddenException();
      }

      let user = (await this._userService.getUserById(payload.id)) as User | null;

      if (!user) {
        throw new HttpForbiddenException();
      }

      if (!user.activated || user.disabled) {
        throw new HttpForbiddenException();
      }

      // signed before the last password reset / deletion of this account
      if (isSessionTokenRevoked(payload, user.tokenVersion)) {
        throw new HttpForbiddenException();
      }

      // security phase B5a: a revoked session (signed out from the Security
      // tab, "this wasn't me") is refused. Tokens signed before the session
      // list existed get a row the first time they are seen.
      const sessionKey = sessionKeyFor(payload as any, String(auth));
      const session = await this._securityService.checkSession(
        user.id,
        sessionKey,
        {
          userAgent: req.headers['user-agent'] as string,
          ip: getClientIp(req),
          country: countryFromHeaders(req.headers),
        }
      );
      if (!session.ok) {
        throw new HttpForbiddenException();
      }
      // @ts-ignore
      req.sessionKey = sessionKey;

      // staff without 2FA: no /admin and no impersonation until it is set up
      if (
        user.isSuperAdmin &&
        matchesAny(this.pathOf(req), ADMIN_PATHS) &&
        (await this._securityService.policyFor(user, null)).adminBlocked
      ) {
        throw new HttpException(
          {
            code: 'TWO_FACTOR_SETUP_REQUIRED',
            msg: 'Set up two-factor sign-in to use the admin area.',
          },
          403
        );
      }

      const impersonate = req.cookies.impersonate || req.headers.impersonate;
      if (user?.isSuperAdmin && impersonate) {
        const loadImpersonate = await this._organizationService.getUserOrg(
          impersonate
        );

        if (loadImpersonate) {
          user = stripSecurityFields(loadImpersonate.user) as User;
          user.isSuperAdmin = true;

          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-expect-error
          req.user = user;

          // @ts-ignore
          loadImpersonate.organization.users =
            loadImpersonate.organization.users.filter(
              (f) => f.userId === user.id
            );
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-expect-error
          req.org = loadImpersonate.organization;

          setSentryUserContext({
            userId: user.id,
            email: user.email,
            orgId: loadImpersonate.organization.id,
            paymentId: loadImpersonate.organization.paymentId,
          });
          next();
          return;
        }
      }

      user = stripSecurityFields(user) as User;
      const organization = (
        await this._organizationService.getOrgsByUserId(user.id)
      ).filter((f) => !f.users[0].disabled);
      const setOrg =
        organization.find((org) => org.id === orgHeader) ||
        organization.find((org) => org.subscription) ||
        organization[0];

      if (!organization) {
        throw new HttpForbiddenException();
      }

      if (!setOrg.apiKey) {
        await this._organizationService.updateApiKey(setOrg.id);
      }

      // workspace "require 2FA": once the 7-day grace is over a member without
      // it can only reach the setup endpoints until they have set it up
      const policy = await this._securityService.policyFor(
        {
          id: user.id,
          isSuperAdmin: user.isSuperAdmin,
          twoFactorEnabledAt: (user as any).twoFactorEnabledAt,
        },
        setOrg as any
      );
      if (policy.blocked && !matchesAny(this.pathOf(req), BLOCKED_ALLOWED_PATHS)) {
        throw new HttpException(
          {
            code: 'TWO_FACTOR_SETUP_REQUIRED',
            msg: 'Your workspace requires two-factor sign-in. Set it up to continue.',
          },
          403
        );
      }

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      req.user = user;

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error
      req.org = setOrg;

      setSentryUserContext({
        userId: user.id,
        email: user.email,
        orgId: setOrg.id,
        paymentId: setOrg.paymentId,
      });
    } catch (err) {
      // a deliberate 403 with a code (set up 2FA) keeps its body
      if (err instanceof HttpException && !(err instanceof HttpForbiddenException)) {
        throw err;
      }
      throw new HttpForbiddenException();
    }
    next();
  }

  private pathOf(req: Request) {
    // the api may be mounted under a prefix (/api): match on the route itself
    const path = (req.originalUrl || req.url || '').split('?')[0];
    return path.replace(/^\/api(?=\/)/, '');
  }
}
