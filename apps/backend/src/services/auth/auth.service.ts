import { HttpException, Injectable } from '@nestjs/common';
import { Provider, User } from '@prisma/client';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { AuthProviderManager } from '@gitroom/backend/services/auth/providers/providers.manager';
import dayjs from 'dayjs';
import {
  AUTH_SESSION_TTL,
  signPurposeToken,
  verifyPurposeToken,
} from '@gitroom/helpers/auth/purpose.tokens';
import { randomUUID } from 'crypto';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';
import {
  describeUserAgent,
  looksLikeRecoveryCode,
  stripSecurityFields,
  TRUST_DEVICE_DAYS,
} from '@gitroom/helpers/auth/two.factor';
import { ForgotReturnPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot-return.password.dto';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { NewsletterService } from '@gitroom/nestjs-libraries/newsletter/newsletter.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';

// ViralGenHub: a self-explanatory activation email. A bare "click here" link
// with no context is a strong spam signal for Gmail and Outlook.
const activationEmail = (url: string) => `
<p>Thanks for signing up to ${process.env.EMAIL_FROM_NAME || 'ViralGenHub'}.</p>
<p>Please confirm your email address to activate your account:</p>
<p><a href="${url}" style="display:inline-block;background:#6d28d9;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Activate my account</a></p>
<p style="font-size:13px;color:#6b7280">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${url}</span></p>
<p style="font-size:13px;color:#6b7280">If you did not sign up, you can ignore this email and no account will be activated.</p>
<p style="font-size:13px;color:#6b7280">For product news and tips, follow us on <a href="https://t.me/viralgenhub" style="color:#6d28d9">Telegram</a>, or see <a href="https://viralgenhub.com/follow" style="color:#6d28d9">all our channels</a>.</p>
`;

// ViralGenHub: same self-explanatory style as the activation email.
const resetEmail = (url: string) => `
<p>We received a request to reset the password for your ${process.env.EMAIL_FROM_NAME || 'ViralGenHub'} account.</p>
<p><a href="${url}" style="display:inline-block;background:#6d28d9;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Reset my password</a></p>
<p style="font-size:13px;color:#6b7280">The link expires in 20 minutes. If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${url}</span></p>
<p style="font-size:13px;color:#6b7280">If you did not ask to reset your password, you can ignore this email; your password stays the same.</p>
`;

// Security phase B5a: sent when an account signs in from a browser it has not
// used before. The link signs everything out and starts a password reset.
const newDeviceEmail = (
  when: string,
  device: string,
  country: string | null | undefined,
  secureUrl: string
) => `
<p>Your ${process.env.EMAIL_FROM_NAME || 'ViralGenHub'} account was just signed in to from a new browser or device.</p>
<p><strong>When:</strong> ${when}<br><strong>Device:</strong> ${device}${
  country ? `<br><strong>Approximate location:</strong> ${country}` : ''
}</p>
<p>If this was you, there is nothing to do.</p>
<p>If it was not you, secure your account now. This signs out every device and sends you a link to choose a new password.</p>
<p><a href="${secureUrl}" style="display:inline-block;background:#b91c1c;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">This wasn't me</a></p>
<p style="font-size:13px;color:#6b7280">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${secureUrl}</span></p>
`;

// How long a social sign-in handle can be turned into an account or a login.
const PROVIDER_HANDLE_TTL_SECONDS = 15 * 60;

// What the controller knows about the request that is signing in.
export type SessionMeta = {
  ip?: string | null;
  userAgent?: string | null;
  country?: string | null;
  // request cookies (device id and trusted-device token)
  cookies?: Record<string, string | undefined>;
};

// a user row as the sign-in paths load it (full row, or a selected subset)
type LoginUser = { id: string; email?: string; [key: string]: any };

export type LoginOutcome = {
  addedOrg?: any;
  // the session, when sign-in is complete
  jwt?: string;
  // the second factor is still owed
  challenge?: {
    token: string;
    methods: { totp: boolean; passkeys: number };
  };
  // device id to set as a cookie (a new browser)
  deviceId?: string;
  // a "trust this device" token to set as a cookie
  trustToken?: string;
};

@Injectable()
export class AuthService {
  constructor(
    private _userService: UsersService,
    private _organizationService: OrganizationService,
    private _emailService: EmailService,
    private _providerManager: AuthProviderManager,
    private _securityService: SecurityService
  ) {}
  async canRegister(provider: string) {
    if (
      process.env.DISABLE_REGISTRATION !== 'true' ||
      provider === Provider.GENERIC
    ) {
      return true;
    }

    return (await this._organizationService.getCount()) === 0;
  }

  async routeAuth(
    provider: Provider,
    body: CreateOrgUserDto | LoginUserDto,
    ip: string,
    userAgent: string,
    addToOrg?: boolean | { orgId: string; role: 'USER' | 'ADMIN'; id: string },
    meta: SessionMeta = {}
  ): Promise<LoginOutcome> {
    meta = { ip, userAgent, ...meta };
    if (provider === Provider.LOCAL) {
      if (process.env.DISALLOW_PLUS && body.email.includes('+')) {
        throw new Error('Email with plus sign is not allowed');
      }
      if (body instanceof CreateOrgUserDto) {
        body.email = body.email.toLowerCase();
      }
      const user = await this._userService.getUserByEmail(body.email);
      if (body instanceof CreateOrgUserDto) {
        // the e-mail is also taken when an activated account holds it under
        // a social provider, otherwise a password sign-up makes a second
        // user and organisation for the same person
        if (
          user ||
          (await this._userService.getActivatedUserByEmailAnyProvider(
            body.email
          ))
        ) {
          throw new Error('Email already exists');
        }

        if (!(await this.canRegister(provider))) {
          throw new Error('Registration is disabled');
        }

        const create = await this._organizationService.createOrgAndUser(
          body,
          ip,
          userAgent
        );

        const addedOrg =
          addToOrg && typeof addToOrg !== 'boolean'
            ? await this._organizationService.addUserToOrg(
                create.users[0].user.id,
                addToOrg.id,
                addToOrg.orgId,
                addToOrg.role
              )
            : false;

        const obj = {
          addedOrg,
          ...(await this.startSession(create.users[0].user, meta)),
        };
        await this._emailService.sendEmailSync(
          body.email,
          'Activate your account',
          activationEmail(
            `${process.env.FRONTEND_URL}/auth/activate/${signPurposeToken(
              'activate',
              { id: create.users[0].user.id, email: body.email }
            )}`
          )
        );
        return obj;
      }

      if (!user || !(await AuthChecker.comparePassword(body.password, user.password))) {
        throw new Error('Invalid user name or password');
      }

      if (!user.activated) {
        throw new Error('User is not activated');
      }

      this.assertNotDisabled(user);

      return { addedOrg: false, ...(await this.completeLogin(user, meta)) };
    }

    const user = await this.loginOrRegisterProvider(
      provider,
      body as CreateOrgUserDto,
      ip,
      userAgent
    );
    this.assertNotDisabled(user);

    const outcome = await this.completeLogin(user, meta);

    // an invite is only accepted once sign-in is complete (not while the
    // second factor is still owed)
    const addedOrg =
      !outcome.challenge && addToOrg && typeof addToOrg !== 'boolean'
        ? await this._organizationService.addUserToOrg(
            user.id,
            addToOrg.id,
            addToOrg.orgId,
            addToOrg.role
          )
        : false;
    return { addedOrg, ...outcome };
  }

  public getOrgFromCookie(cookie?: string) {
    if (!cookie) {
      return false;
    }

    const getOrg = verifyPurposeToken<{
      email: string;
      role: 'USER' | 'ADMIN';
      orgId: string;
      id: string;
      timeLimit: string;
    }>(cookie, 'invite');
    if (!getOrg || !getOrg.orgId || dayjs(getOrg.timeLimit).isBefore(dayjs())) {
      return false;
    }

    return getOrg;
  }

  private async loginOrRegisterProvider(
    provider: Provider,
    body: CreateOrgUserDto,
    ip: string,
    userAgent: string
  ) {
    const providerInstance = this._providerManager.getProvider(provider);
    const providerToken = await this.useProviderHandle(
      provider,
      body.providerToken
    );
    const providerUser = await providerInstance.getUser(providerToken);

    if (!providerUser || !providerUser.id) {
      throw new Error('Invalid provider token');
    }

    const user = await this.getUserForProviderLogin(providerUser, provider);
    if (user) {
      return user;
    }

    if (!(await this.canRegister(provider))) {
      throw new Error('Registration is disabled');
    }

    const create = await this._organizationService.createOrgAndUser(
      {
        company: body.company,
        email: providerUser.email,
        password: '',
        provider,
        providerId: providerUser.id,
        datafast_visitor_id: body.datafast_visitor_id,
      },
      ip,
      userAgent
    );

    this._track('register', providerUser.email, body.datafast_visitor_id).catch(
      (err) => {}
    );

    await NewsletterService.register(providerUser.email);

    try {
      if (providerInstance?.postRegistration) {
        await providerInstance.postRegistration(providerToken, create.id);
      }
    } catch (err) {
      // Don't fail registration if postRegistration fails
    }

    return create.users[0].user;
  }

  // The client never holds or sends the provider's own token. After the code
  // exchange it gets a random handle, which names the token in Redis: tied to
  // one provider, short-lived, good for one use and not a session.
  private async issueProviderHandle(provider: string, providerToken: string) {
    const handle = makeSecureId(64);
    await ioRedis.set(
      `providerToken:${provider}:${handle}`,
      providerToken,
      'EX',
      PROVIDER_HANDLE_TTL_SECONDS
    );
    return handle;
  }

  private async useProviderHandle(provider: string, handle: string) {
    const key = `providerToken:${provider}:${handle}`;
    const providerToken = handle ? await ioRedis.get(key) : null;
    // of two requests with one handle, only the one that deletes it goes on
    if (!providerToken || !(await ioRedis.del(key))) {
      throw new Error('Invalid provider token');
    }
    return providerToken;
  }

  // One account per verified e-mail: users are unique on (email, providerName)
  // and the row cannot be moved between providers, so after the exact
  // (providerId, providerName) match fails, a sign-in whose e-mail the
  // provider has verified is a login to the activated account that already
  // holds that e-mail, whatever provider created it. Without that, a Google
  // sign-in on a password account made a second user and organisation.
  private async getUserForProviderLogin(
    providerUser: { id: string; email: string; emailVerified?: boolean },
    provider: Provider
  ) {
    const user = await this._userService.getUserByProvider(
      providerUser.id,
      provider
    );
    if (user) {
      return user;
    }

    if (!providerUser.emailVerified || !providerUser.email) {
      return null;
    }

    return this._userService.getActivatedUserByEmailAnyProvider(
      providerUser.email
    );
  }

  private async _track(
    name: string,
    email: string,
    datafast_visitor_id: string
  ) {
    if (email && datafast_visitor_id && process.env.DATAFAST_API_KEY) {
      try {
        await fetch('https://datafa.st/api/v1/goals', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.DATAFAST_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            datafast_visitor_id: datafast_visitor_id,
            name: name,
            metadata: {
              email,
            },
          }),
        });
      } catch (err) {}
    }
  }

  async forgot(email: string) {
    const user = await this._userService.getUserByEmail(email);
    if (!user || user.providerName !== Provider.LOCAL) {
      return false;
    }

    // `v` ties the link to the account as it is now: using it (or any other
    // password reset) moves tokenVersion, and the link stops working
    const resetValues = signPurposeToken('reset', {
      id: user.id,
      v: user.tokenVersion || 0,
    });

    await this._emailService.sendEmailSync(
      user.email,
      'Reset your password',
      resetEmail(`${process.env.FRONTEND_URL}/auth/forgot/${resetValues}`)
    );
  }

  async forgotReturn(body: ForgotReturnPasswordDto) {
    const token = verifyPurposeToken<{ id: string; v?: number }>(
      body.token,
      'reset'
    );
    if (!token || typeof token.v !== 'number') {
      return false;
    }
    const user = await this._userService.getUserById(token.id);
    if (!user || (user.tokenVersion || 0) !== token.v) {
      return false;
    }

    // the version is part of the update, so of two requests with one link
    // only one can write
    return this._userService
      .updatePassword(token.id, body.password, token.v)
      .catch((err) => {
        if (err?.code === 'P2025') {
          return false;
        }
        throw err;
      });
  }

  async activate(code: string, tracking: string, meta: SessionMeta = {}) {
    const token = verifyPurposeToken(code, 'activate');
    if (!token?.email) {
      return false;
    }
    const user = { ...token, activated: false } as {
      id: string;
      activated: boolean;
      email: string;
    };
    if (user.id && !user.activated) {
      const getUserAgain = await this._userService.getUserByEmail(user.email);
      if (!getUserAgain || getUserAgain.id !== user.id || getUserAgain.activated) {
        return false;
      }
      await this._userService.activateUser(user.id);
      user.activated = true;
      this._track('register', user.email, tracking).catch((err) => {});
      await NewsletterService.register(user.email);
      // the session is signed from the stored row, not from the emailed token
      return (await this.startSession({ ...getUserAgain, activated: true }, meta))
        .jwt;
    }

    return false;
  }

  async resendActivationEmail(email: string) {
    const user = await this._userService.getUserByEmail(email);

    // same reply whether the e-mail is unknown, pending or already activated,
    // so the endpoint cannot be used to find out which addresses have accounts
    if (!user || user.activated) {
      return true;
    }

    await this._emailService.sendEmailSync(
      user.email,
      'Activate your account',
      activationEmail(
        `${process.env.FRONTEND_URL}/auth/activate/${signPurposeToken(
          'activate',
          { id: user.id, email: user.email }
        )}`
      )
    );

    return true;
  }

  oauthLink(provider: string, query?: any) {
    const providerInstance = this._providerManager.getProvider(provider);
    return providerInstance.generateLink(query);
  }

  async checkExists(
    provider: string,
    code: string,
    redirectUri?: string,
    state?: string,
    stateCookie?: string,
    meta: SessionMeta = {}
  ): Promise<LoginOutcome & { token?: string }> {
    // a mobile client keeps no cookies and passes this server's mobile callback
    // as redirect_uri; the web flow never passes one. Only that exact address
    // goes without the state nonce
    const fromMobile =
      !!process.env.NEXT_PUBLIC_BACKEND_URL &&
      redirectUri ===
        `${process.env.NEXT_PUBLIC_BACKEND_URL.replace(
          /\/+$/,
          ''
        )}/auth/oauth-mobile-callback`;
    if (
      !process.env.NOT_SECURED &&
      !fromMobile &&
      (!state || state !== stateCookie)
    ) {
      throw new Error('Invalid state');
    }

    const providerInstance = this._providerManager.getProvider(provider);
    const token = await providerInstance.getToken(code, redirectUri);
    const user = await providerInstance.getUser(token);
    if (!user || !user.id) {
      throw new Error('Invalid user');
    }
    const checkExists = await this.getUserForProviderLogin(
      user,
      provider as Provider
    );
    if (checkExists) {
      this.assertNotDisabled(checkExists);
      return this.completeLogin(checkExists, meta);
    }

    return { token: await this.issueProviderHandle(provider, token) };
  }

  // set by a super admin (admin.controller); the middleware refuses the
  // sessions, this refuses new logins with a message the user can act on
  private assertNotDisabled(user: { disabled?: boolean }) {
    if (user.disabled) {
      // an HttpException: the OAuth callback route has no try/catch of its own
      throw new HttpException(
        'This account has been disabled. Contact support.',
        400
      );
    }
  }

  // ---- sessions and second factor -----------------------------------------------

  private isTrustedDevice(
    user: { id: string; tokenVersion?: number; twoFactorEnabledAt?: Date | null },
    cookies?: Record<string, string | undefined>
  ) {
    const token = cookies?.vgh_trust;
    if (!token) {
      return false;
    }
    const t = verifyPurposeToken<{ id: string; tv: number; tfa: number }>(
      token,
      'trusted-device'
    );
    return (
      !!t &&
      t.id === user.id &&
      t.tv === (user.tokenVersion ?? 0) &&
      t.tfa === (user.twoFactorEnabledAt?.getTime() ?? 0)
    );
  }

  // Password and OAuth sign-in both end here. A user with a second factor gets
  // a 5-minute challenge token instead of a session (unless this browser was
  // trusted for 30 days); everyone else is signed in exactly as before.
  private async completeLogin(
    user: LoginUser,
    meta: SessionMeta
  ): Promise<Omit<LoginOutcome, 'addedOrg'>> {
    const factors = await this._securityService.getSecondFactors(user.id);
    if (factors.any) {
      const full = await this._userService.getUserById(user.id);
      if (!full || !this.isTrustedDevice(full, meta.cookies)) {
        return {
          challenge: {
            token: signPurposeToken('twofactor', { id: user.id }),
            methods: { totp: factors.totp, passkeys: factors.passkeys },
          },
        };
      }
    }
    return this.startSession(user, meta);
  }

  // The second step of sign-in: the challenge token plus a code, a recovery
  // code or a passkey assertion.
  async completeTwoFactor(
    challengeToken: string,
    input: {
      code?: string;
      recoveryCode?: string;
      passkey?: { challengeId: string; response: any };
      trustDevice?: boolean;
    },
    meta: SessionMeta
  ): Promise<LoginOutcome> {
    const challenge = verifyPurposeToken<{ id: string }>(
      challengeToken,
      'twofactor'
    );
    if (!challenge) {
      throw new HttpException(
        { code: 'CHALLENGE_EXPIRED', msg: 'Your sign-in timed out. Sign in again.' },
        400
      );
    }
    const user = await this._userService.getUserById(challenge.id);
    if (!user || !user.activated) {
      throw new HttpException('Invalid sign-in', 400);
    }
    this.assertNotDisabled(user);

    if (input.passkey) {
      await this._securityService.passkeyAuthVerify(
        input.passkey.challengeId,
        input.passkey.response,
        user.id
      );
    } else if (
      !(await this._securityService.verifySecondFactor(user.id, {
        code: input.code,
        recoveryCode: input.recoveryCode,
      }))
    ) {
      throw new HttpException(
        { code: 'WRONG_CODE', msg: 'That code is not right.' },
        400
      );
    }

    const session = await this.startSession(user, meta);
    return {
      ...session,
      trustToken: input.trustDevice
        ? this.signTrustToken(user)
        : undefined,
    };
  }

  signTrustToken(user: {
    id: string;
    tokenVersion?: number;
    twoFactorEnabledAt?: Date | null;
  }) {
    return AuthChecker.signJWT(
      {
        id: user.id,
        purpose: 'trusted-device',
        tv: user.tokenVersion ?? 0,
        tfa: user.twoFactorEnabledAt?.getTime() ?? 0,
      },
      { expiresIn: `${TRUST_DEVICE_DAYS}d` }
    );
  }

  twoFactorPasskeyOptions(challengeToken: string) {
    const challenge = verifyPurposeToken<{ id: string }>(
      challengeToken,
      'twofactor'
    );
    if (!challenge) {
      throw new HttpException(
        { code: 'CHALLENGE_EXPIRED', msg: 'Your sign-in timed out. Sign in again.' },
        400
      );
    }
    return this._securityService.passkeyAuthOptions(challenge.id);
  }

  // password-less: the passkey is the whole sign-in (it proves possession and
  // user verification), so there is no second step
  passkeyLoginOptions() {
    return this._securityService.passkeyAuthOptions();
  }

  async passkeyLogin(
    challengeId: string,
    response: any,
    meta: SessionMeta
  ): Promise<LoginOutcome> {
    const userId = await this._securityService.passkeyAuthVerify(
      challengeId,
      response
    );
    const user = await this._userService.getUserById(userId);
    if (!user || !user.activated) {
      throw new HttpException('Invalid sign-in', 400);
    }
    this.assertNotDisabled(user);
    return this.startSession(user, meta);
  }

  // "This wasn't me": signs every session out and starts a password reset
  async secureAccount(token: string) {
    const t = verifyPurposeToken<{ id: string }>(token, 'secure-account');
    if (!t) {
      return false;
    }
    const user = await this._userService.getUserById(t.id);
    if (!user) {
      return false;
    }
    await this._securityService.revokeAllSessions(user.id);
    if (user.providerName === Provider.LOCAL) {
      await this.forgot(user.email);
    }
    return true;
  }

  // The only signer of login sessions: 30-day expiry, the user's current
  // tokenVersion so a later password reset or deletion refuses this token, and
  // a `jti` that names the Session row (revocation, the sessions list, step-up).
  // Creates that row. Returns the JWT and, for a browser we have not seen
  // before, the device id to set as a cookie (and sends the new-device email).
  private async startSession(
    user: LoginUser,
    meta: SessionMeta
  ): Promise<Pick<LoginOutcome, 'jwt' | 'deviceId'>> {
    const knownDevice = meta.cookies?.vgh_device;
    const deviceId = knownDevice || randomUUID();
    const jti = randomUUID();

    const newDevice = await this._securityService
      .isNewDevice(user.id, knownDevice)
      .catch(() => false);

    await this._securityService.createSession({
      id: jti,
      userId: user.id,
      userAgent: meta.userAgent || null,
      ip: meta.ip || null,
      country: meta.country || null,
      deviceId,
    });

    if (newDevice) {
      this.sendNewDeviceEmail(user, meta).catch(() => {});
    }

    const safe = stripSecurityFields(user as Record<string, any>);
    const jwt = AuthChecker.signJWT(
      { ...safe, tokenVersion: user.tokenVersion ?? 0 },
      { expiresIn: AUTH_SESSION_TTL, jwtid: jti }
    );
    return { jwt, deviceId: knownDevice ? undefined : deviceId };
  }

  private async sendNewDeviceEmail(
    user: { id: string; email?: string },
    meta: SessionMeta
  ) {
    if (!user.email) {
      return;
    }
    const secureUrl = `${process.env.FRONTEND_URL}/auth/secure/${signPurposeToken(
      'secure-account',
      { id: user.id }
    )}`;
    await this._emailService.sendEmailSync(
      user.email,
      'New sign-in to your account',
      newDeviceEmail(
        new Date().toUTCString(),
        describeUserAgent(meta.userAgent),
        meta.country,
        secureUrl
      )
    );
  }
}
