import { sign } from 'jsonwebtoken';

jest.mock('@gitroom/nestjs-libraries/chat/mastra.service', () => ({ MastraService: class {} }));
jest.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({
  setSentryUserContext: jest.fn(),
}));
jest.mock('@simplewebauthn/server', () => ({}));
jest.mock('@gitroom/helpers/auth/auth.service', () => {
  const { sign, verify } = require('jsonwebtoken');
  return {
    AuthService: {
      signJWT: (v: object, o?: any) => sign(v, process.env.JWT_SECRET!, o),
      verifyJWT: (t: string) => verify(t, process.env.JWT_SECRET!),
    },
  };
});
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({
  UsersService: class {},
}));

import { AuthMiddleware } from './auth.middleware';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';

const DAY = 24 * 60 * 60 * 1000;

const setup = (opts: {
  user?: any;
  org?: any;
  sessionOk?: boolean;
  passkeys?: number;
}) => {
  process.env.JWT_SECRET = 'test-secret';
  process.env.FRONTEND_URL = 'https://app.example.test';
  const user = {
    id: 'u1',
    email: 'u1@example.test',
    activated: true,
    disabled: false,
    isSuperAdmin: false,
    tokenVersion: 0,
    password: 'hash',
    twoFactorSecret: 'secret',
    twoFactorEnabledAt: null,
    ...opts.user,
  };
  const org = {
    id: 'o1',
    apiKey: 'k',
    requireTwoFactorSince: null,
    users: [{ disabled: false, role: 'USER' }],
    ...opts.org,
  };
  const users: any = { getUserById: jest.fn(async () => ({ ...user })) };
  const orgs: any = {
    getOrgsByUserId: jest.fn(async () => [org]),
    updateApiKey: jest.fn(),
  };
  const security: any = Object.create(SecurityService.prototype);
  security._sessions = new Map();
  security._passkeyCount = new Map();
  security._repo = {
    getSession: jest.fn(async (id: string) => ({
      id,
      userId: 'u1',
      revokedAt: opts.sessionOk === false ? new Date() : null,
      stepUpAt: new Date(),
      lastSeenAt: new Date(),
    })),
    createSession: jest.fn(),
    touchSession: jest.fn(),
    countPasskeys: jest.fn(async () => opts.passkeys ?? 0),
  };
  const mw = new AuthMiddleware(orgs, users, security);
  const token = sign({ id: 'u1', tokenVersion: 0, jti: 'jti-x' }, 'test-secret');
  const run = async (url = '/posts') => {
    const req: any = {
      headers: { 'user-agent': 'ua' },
      cookies: { auth: token },
      method: 'GET',
      originalUrl: url,
      ip: '1.2.3.4',
    };
    const next = jest.fn();
    await mw.use(req, {} as any, next);
    return { req, next };
  };
  return { run };
};

describe('AuthMiddleware: sessions and 2FA policy', () => {
  it('a user without 2FA passes exactly as before, with no secrets on req.user', async () => {
    const { run } = setup({});
    const { req, next } = await run();
    expect(next).toHaveBeenCalled();
    expect(req.user.id).toBe('u1');
    expect(req.user).not.toHaveProperty('password');
    expect(req.user).not.toHaveProperty('twoFactorSecret');
    expect(req.sessionKey).toBe('jti-x');
  });

  it('a revoked session is refused', async () => {
    const { run } = setup({ sessionOk: false });
    await expect(run()).rejects.toMatchObject({ status: 403 });
  });

  it('workspace require-2FA: day 6 passes, day 8 is blocked except the setup endpoints', async () => {
    const day6 = setup({ org: { requireTwoFactorSince: new Date(Date.now() - 6.5 * DAY) } });
    await expect(day6.run('/posts')).resolves.toBeDefined();

    const day8 = setup({ org: { requireTwoFactorSince: new Date(Date.now() - 8 * DAY) } });
    await expect(day8.run('/posts')).rejects.toMatchObject({
      status: 403,
      response: { code: 'TWO_FACTOR_SETUP_REQUIRED' },
    });
    await expect(day8.run('/security/totp/begin')).resolves.toBeDefined();
    await expect(day8.run('/user/self')).resolves.toBeDefined();
  });

  it('a member who has set up 2FA is never blocked', async () => {
    const { run } = setup({
      user: { twoFactorEnabledAt: new Date() },
      org: { requireTwoFactorSince: new Date(Date.now() - 30 * DAY) },
    });
    await expect(run('/posts')).resolves.toBeDefined();
  });

  it('staff without 2FA: refused on /admin and impersonation, allowed elsewhere', async () => {
    const { run } = setup({ user: { isSuperAdmin: true } });
    await expect(run('/admin/users')).rejects.toMatchObject({
      status: 403,
      response: { code: 'TWO_FACTOR_SETUP_REQUIRED' },
    });
    await expect(run('/user/impersonate')).rejects.toMatchObject({ status: 403 });
    await expect(run('/posts')).resolves.toBeDefined();
    await expect(run('/api/admin/users')).rejects.toMatchObject({ status: 403 });
  });

  it('staff with 2FA (TOTP or a passkey) reach /admin', async () => {
    const totp = setup({ user: { isSuperAdmin: true, twoFactorEnabledAt: new Date() } });
    await expect(totp.run('/admin/users')).resolves.toBeDefined();
    const passkey = setup({ user: { isSuperAdmin: true }, passkeys: 1 });
    await expect(passkey.run('/admin/users')).resolves.toBeDefined();
  });
});
