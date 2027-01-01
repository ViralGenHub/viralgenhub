import { verify } from 'jsonwebtoken';

jest.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: jest.fn(),
  generateRegistrationOptions: jest.fn(),
  verifyAuthenticationResponse: jest.fn(),
  verifyRegistrationResponse: jest.fn(),
}));
jest.mock('@gitroom/backend/services/auth/providers/providers.manager', () => ({
  AuthProviderManager: class {},
}));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({
  NewsletterService: { register: jest.fn() },
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({
  UsersService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/helpers/auth/auth.service', () => {
  const { sign, verify } = require('jsonwebtoken');
  return {
    AuthService: {
      comparePassword: async (p: string, h: string) => h === `hashed:${p}`,
      hashPassword: async (p: string) => `hashed:${p}`,
      signJWT: (v: object, o?: any) => sign(v, process.env.JWT_SECRET!, o),
      verifyJWT: (t: string) => verify(t, process.env.JWT_SECRET!),
    },
  };
});

import { AuthService, SessionMeta } from './auth.service';
import { signPurposeToken } from '@gitroom/helpers/auth/purpose.tokens';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

const ip = '203.0.113.9';
const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0 Safari/537.36';

const baseUser = (extra: any = {}) => ({
  id: 'u1',
  email: 'u1@example.test',
  password: 'hashed:pw',
  providerName: 'LOCAL',
  activated: true,
  disabled: false,
  isSuperAdmin: false,
  tokenVersion: 0,
  twoFactorSecret: 'SECRET-MUST-NOT-LEAK',
  twoFactorRecoveryCodes: ['hash1'],
  twoFactorEnabledAt: null as Date | null,
  ...extra,
});

const build = (opts: { user: any; factors: any; sessionsSeen?: boolean }) => {
  const security: any = {
    getSecondFactors: jest.fn(async () => opts.factors),
    isNewDevice: jest.fn(async () => false),
    createSession: jest.fn(async () => undefined),
    verifySecondFactor: jest.fn(async () => true),
    passkeyAuthVerify: jest.fn(async () => opts.user.id),
    revokeAllSessions: jest.fn(async () => ({ revoked: 1 })),
  };
  const users: any = {
    getUserByEmail: jest.fn(async () => opts.user),
    getUserById: jest.fn(async () => opts.user),
    getUserByProvider: jest.fn(async () => opts.user),
    getActivatedUserByEmailAnyProvider: jest.fn(async () => opts.user),
  };
  const orgs: any = { addUserToOrg: jest.fn(async () => ({ organizationId: 'o' })) };
  const email: any = { sendEmailSync: jest.fn(async () => undefined) };
  const providerInstance = {
    getToken: jest.fn(async () => 'provider-token'),
    getUser: jest.fn(async () => ({
      id: 'g-1',
      email: opts.user.email,
      emailVerified: true,
    })),
  };
  const providers: any = { getProvider: jest.fn(() => providerInstance) };
  const svc = new AuthService(users, orgs, email, providers, security);
  return { svc, security, users, orgs, email, providers };
};

const decode = (jwt: string) => verify(jwt, process.env.JWT_SECRET!) as any;

describe('AuthService: sign-in with and without 2FA', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret';
    process.env.FRONTEND_URL = 'https://app.example.test';
    delete process.env.NOT_SECURED;
  });

  describe('a user WITHOUT 2FA (regression: exactly as before)', () => {
    const noFactors = { totp: false, passkeys: 0, any: false };

    it('password login returns a session at once, no challenge', async () => {
      const { svc, security } = build({ user: baseUser(), factors: noFactors });
      const res = await svc.routeAuth(
        'LOCAL' as any,
        { email: 'u1@example.test', password: 'pw', provider: 'LOCAL' } as any,
        ip,
        ua
      );
      expect(res.challenge).toBeUndefined();
      expect(res.addedOrg).toBe(false);
      const claims = decode(res.jwt!);
      expect(claims.id).toBe('u1');
      expect(claims.tokenVersion).toBe(0);
      // 30-day expiry as before, plus the new jti that names the session row
      expect(claims.exp - claims.iat).toBe(30 * 24 * 60 * 60);
      expect(typeof claims.jti).toBe('string');
      expect(security.createSession).toHaveBeenCalledWith(
        expect.objectContaining({ id: claims.jti, userId: 'u1', userAgent: ua, ip })
      );
    });

    it('never puts the password hash or any 2FA secret in the token', async () => {
      const { svc } = build({ user: baseUser(), factors: noFactors });
      const res = await svc.routeAuth(
        'LOCAL' as any,
        { email: 'u1@example.test', password: 'pw', provider: 'LOCAL' } as any,
        ip,
        ua
      );
      const claims = decode(res.jwt!);
      expect(JSON.stringify(claims)).not.toContain('SECRET-MUST-NOT-LEAK');
      expect(JSON.stringify(claims)).not.toContain('hashed:pw');
      expect(claims).not.toHaveProperty('twoFactorRecoveryCodes');
    });

    it('Google sign-in returns a session at once and still accepts an invite', async () => {
      const { svc, orgs } = build({ user: baseUser({ providerName: 'GOOGLE' }), factors: noFactors });
      const res = await svc.checkExists('GOOGLE', 'code', 'https://x/cb');
      expect(res.challenge).toBeUndefined();
      expect(decode(res.jwt!).id).toBe('u1');
      // the handle the code exchange would have issued
      await ioRedis.set('providerToken:GOOGLE:t', 'provider-token');
      const login = await svc.routeAuth(
        'GOOGLE' as any,
        { providerToken: 't' } as any,
        ip,
        ua,
        { orgId: 'o', role: 'USER', id: 'i' }
      );
      expect(login.jwt).toBeDefined();
      expect(orgs.addUserToOrg).toHaveBeenCalled();
    });

    it('a wrong password is still refused', async () => {
      const { svc } = build({ user: baseUser(), factors: noFactors });
      await expect(
        svc.routeAuth('LOCAL' as any, { email: 'u1@example.test', password: 'bad' } as any, ip, ua)
      ).rejects.toThrow('Invalid user name or password');
    });
  });

  describe('a user WITH 2FA', () => {
    const totp = { totp: true, passkeys: 0, any: true };
    const user = () => baseUser({ twoFactorEnabledAt: new Date('2026-12-01') });

    it('password login gets a 5-minute challenge and NO session', async () => {
      const { svc, security } = build({ user: user(), factors: totp });
      const res = await svc.routeAuth(
        'LOCAL' as any,
        { email: 'u1@example.test', password: 'pw', provider: 'LOCAL' } as any,
        ip,
        ua
      );
      expect(res.jwt).toBeUndefined();
      expect(res.challenge?.methods).toEqual({ totp: true, passkeys: 0 });
      const claims = decode(res.challenge!.token);
      expect(claims).toMatchObject({ id: 'u1', purpose: 'twofactor' });
      expect(claims.exp - claims.iat).toBe(300);
      expect(security.createSession).not.toHaveBeenCalled();
    });

    it('Google login for a 2FA user goes to step 2 (no session, no invite accepted yet)', async () => {
      const { svc, security, orgs } = build({ user: user(), factors: totp });
      const res = await svc.checkExists('GOOGLE', 'code', 'https://x/cb');
      expect(res.jwt).toBeUndefined();
      expect(res.challenge).toBeDefined();
      expect(security.createSession).not.toHaveBeenCalled();

      // the handle the code exchange would have issued
      await ioRedis.set('providerToken:GOOGLE:t', 'provider-token');
      const viaRoute = await svc.routeAuth(
        'GOOGLE' as any,
        { providerToken: 't' } as any,
        ip,
        ua,
        { orgId: 'o', role: 'USER', id: 'i' }
      );
      expect(viaRoute.challenge).toBeDefined();
      expect(viaRoute.addedOrg).toBe(false);
      expect(orgs.addUserToOrg).not.toHaveBeenCalled();
    });

    it('a passkey-only user is challenged too', async () => {
      const { svc } = build({
        user: baseUser(),
        factors: { totp: false, passkeys: 2, any: true },
      });
      const res = await svc.checkExists('GOOGLE', 'code', 'https://x/cb');
      expect(res.challenge?.methods).toEqual({ totp: false, passkeys: 2 });
    });

    it('a trusted device (valid 30-day cookie bound to this user) skips step 2', async () => {
      const u = user();
      const { svc } = build({ user: u, factors: totp });
      const trust = svc.signTrustToken(u);
      const meta: SessionMeta = { cookies: { vgh_trust: trust } };
      const res = await svc.routeAuth(
        'LOCAL' as any,
        { email: 'u1@example.test', password: 'pw' } as any,
        ip,
        ua,
        false,
        meta
      );
      expect(res.challenge).toBeUndefined();
      expect(res.jwt).toBeDefined();
    });

    it('the trust cookie does not work for another user, after a password reset, or after 2FA was re-set', async () => {
      const u = user();
      const { svc } = build({ user: u, factors: totp });
      const trust = svc.signTrustToken(u);
      const other = build({ user: { ...u, id: 'u2' }, factors: totp });
      const asOther = await other.svc.checkExists('GOOGLE', 'c', 'r', undefined, undefined, {
        cookies: { vgh_trust: trust },
      });
      expect(asOther.challenge).toBeDefined();

      const afterReset = build({ user: { ...u, tokenVersion: 1 }, factors: totp });
      expect(
        (await afterReset.svc.checkExists('GOOGLE', 'c', 'r', undefined, undefined, {
          cookies: { vgh_trust: trust },
        })).challenge
      ).toBeDefined();

      const reEnrolled = build({
        user: { ...u, twoFactorEnabledAt: new Date('2026-12-10') },
        factors: totp,
      });
      expect(
        (await reEnrolled.svc.checkExists('GOOGLE', 'c', 'r', undefined, undefined, {
          cookies: { vgh_trust: trust },
        })).challenge
      ).toBeDefined();
    });

    it('step 2 with a valid code issues the session and can ask for a trust cookie', async () => {
      const { svc, security } = build({ user: user(), factors: totp });
      const challenge = signPurposeToken('twofactor', { id: 'u1' });
      const res = await svc.completeTwoFactor(challenge, { code: '123456', trustDevice: true }, { ip, userAgent: ua });
      expect(security.verifySecondFactor).toHaveBeenCalledWith('u1', {
        code: '123456',
        recoveryCode: undefined,
      });
      expect(decode(res.jwt!).id).toBe('u1');
      expect(res.trustToken).toBeDefined();
      expect(res.deviceId).toBeDefined();
      expect(security.createSession).toHaveBeenCalled();
    });

    it('step 2 without "trust this device" sets no trust cookie', async () => {
      const { svc } = build({ user: user(), factors: totp });
      const res = await svc.completeTwoFactor(
        signPurposeToken('twofactor', { id: 'u1' }),
        { code: '123456' },
        { ip, userAgent: ua }
      );
      expect(res.trustToken).toBeUndefined();
    });

    it('step 2 with a wrong code is refused and issues nothing', async () => {
      const { svc, security } = build({ user: user(), factors: totp });
      security.verifySecondFactor.mockResolvedValueOnce(false);
      await expect(
        svc.completeTwoFactor(
          signPurposeToken('twofactor', { id: 'u1' }),
          { code: '000000' },
          { ip, userAgent: ua }
        )
      ).rejects.toMatchObject({ status: 400 });
      expect(security.createSession).not.toHaveBeenCalled();
    });

    it('step 2 with an expired, wrong-purpose or session token is refused', async () => {
      const { svc } = build({ user: user(), factors: totp });
      const expired = require('jsonwebtoken').sign(
        { id: 'u1', purpose: 'twofactor' },
        'test-secret',
        { expiresIn: -5 }
      );
      for (const bad of [expired, signPurposeToken('reset', { id: 'u1' }), 'garbage']) {
        await expect(
          svc.completeTwoFactor(bad, { code: '123456' }, { ip, userAgent: ua })
        ).rejects.toMatchObject({ status: 400 });
      }
    });

    it('step 2 by passkey verifies against this user only', async () => {
      const { svc, security } = build({ user: user(), factors: totp });
      const res = await svc.completeTwoFactor(
        signPurposeToken('twofactor', { id: 'u1' }),
        { passkey: { challengeId: 'c1', response: { id: 'x' } } },
        { ip, userAgent: ua }
      );
      expect(security.passkeyAuthVerify).toHaveBeenCalledWith('c1', { id: 'x' }, 'u1');
      expect(res.jwt).toBeDefined();
    });

    it('a disabled user cannot finish step 2', async () => {
      const { svc } = build({ user: user() && baseUser({ disabled: true }), factors: totp });
      await expect(
        svc.completeTwoFactor(
          signPurposeToken('twofactor', { id: 'u1' }),
          { code: '123456' },
          { ip, userAgent: ua }
        )
      ).rejects.toThrow();
    });
  });

  describe('password-less passkey sign-in', () => {
    it('signs in on a verified passkey with no second step', async () => {
      const { svc, security } = build({
        user: baseUser({ password: null }),
        factors: { totp: false, passkeys: 1, any: true },
      });
      const res = await svc.passkeyLogin('c1', { id: 'cred' }, { ip, userAgent: ua });
      expect(security.passkeyAuthVerify).toHaveBeenCalledWith('c1', { id: 'cred' });
      expect(decode(res.jwt!).id).toBe('u1');
    });
  });

  describe('new-device email', () => {
    it('is sent with the time, browser and a "this wasn\'t me" link, only for a new device', async () => {
      const { svc, security, email } = build({
        user: baseUser(),
        factors: { totp: false, passkeys: 0, any: false },
      });
      security.isNewDevice.mockResolvedValueOnce(true);
      await svc.routeAuth(
        'LOCAL' as any,
        { email: 'u1@example.test', password: 'pw' } as any,
        ip,
        ua,
        false,
        { country: 'GB', cookies: {} }
      );
      await new Promise((r) => setImmediate(r));
      expect(email.sendEmailSync).toHaveBeenCalledTimes(1);
      const [to, subject, html] = email.sendEmailSync.mock.calls[0];
      expect(to).toBe('u1@example.test');
      expect(subject).toMatch(/New sign-in/);
      expect(html).toContain('Chrome on macOS');
      expect(html).toContain('GB');
      expect(html).toMatch(/https:\/\/app\.example\.test\/auth\/secure\/[\w-]+\.[\w-]+\.[\w-]+/);

      email.sendEmailSync.mockClear();
      security.isNewDevice.mockResolvedValueOnce(false);
      await svc.routeAuth(
        'LOCAL' as any,
        { email: 'u1@example.test', password: 'pw' } as any,
        ip,
        ua
      );
      await new Promise((r) => setImmediate(r));
      expect(email.sendEmailSync).not.toHaveBeenCalled();
    });

    it('the link signs out everywhere and starts a password reset', async () => {
      const { svc, security, email } = build({
        user: baseUser(),
        factors: { totp: false, passkeys: 0, any: false },
      });
      const token = signPurposeToken('secure-account', { id: 'u1' });
      expect(await svc.secureAccount(token)).toBe(true);
      expect(security.revokeAllSessions).toHaveBeenCalledWith('u1');
      expect(email.sendEmailSync).toHaveBeenCalledWith(
        'u1@example.test',
        'Reset your password',
        expect.stringContaining('/auth/forgot/')
      );
      expect(await svc.secureAccount('garbage')).toBe(false);
      expect(await svc.secureAccount(signPurposeToken('reset', { id: 'u1' }))).toBe(false);
    });
  });
});
