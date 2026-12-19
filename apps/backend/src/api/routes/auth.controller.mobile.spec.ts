// GET /auth/mobile/redeem: the app hand-off. The heavy imports (providers,
// email, Sentry) are not under test; nothing here connects to anything.
jest.mock('@gitroom/backend/services/auth/auth.service', () => ({
  AuthService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/security/turnstile.guard', () => ({
  TurnstileGuard: class {},
}));
jest.mock('@gitroom/nestjs-libraries/security/disposable-email.guard', () => ({
  DisposableEmailGuard: class {},
}));
jest.mock('@gitroom/nestjs-libraries/integrations/social/farcaster.provider', () => ({
  FarcasterProvider: class {},
}));
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: class {},
}));
jest.mock('@sentry/nestjs', () => ({ metrics: { count: jest.fn() } }));

import { AuthController } from './auth.controller';

const FRONT = 'https://app.test';

const make = (redeemTo: string | null, session: any = { jwt: 'jwt1', deviceId: 'dev1' }) => {
  const mobile: any = { redeemHandoff: jest.fn(async () => redeemTo) };
  const auth: any = { startMobileSession: jest.fn(async () => session) };
  const controller = new AuthController(auth, {} as any, mobile);
  const res: any = {
    cookies: {} as Record<string, any>,
    redirected: null as any,
    cookie(name: string, value: string, opts: any) {
      this.cookies[name] = { value, opts };
    },
    setHeader: jest.fn(),
    header: jest.fn(),
    redirect(status: number, url: string) {
      this.redirected = { status, url };
    },
  };
  const call = (q: { code?: string; next?: string; mobile?: string }) =>
    controller.mobileRedeem({ headers: {}, cookies: {} } as any, q.code as any, q.next as any, q.mobile as any, res, '1.2.3.4', 'UA');
  return { controller, mobile, auth, res, call };
};

describe('AuthController.mobileRedeem', () => {
  beforeEach(() => {
    process.env.FRONTEND_URL = FRONT;
  });

  it('signs in with the same cookie password login sets and goes to next', async () => {
    const { res, call, auth } = make('u1');
    await call({ code: 'c', next: '/launches' });
    expect(auth.startMobileSession).toHaveBeenCalledWith('u1', expect.objectContaining({ ip: '1.2.3.4', userAgent: 'UA' }));
    expect(res.cookies.auth.value).toBe('jwt1');
    expect(res.cookies.auth.opts.httpOnly).toBe(true);
    expect(res.cookies.auth.opts.secure).toBe(true);
    expect(res.cookies.vgh_device.value).toBe('dev1');
    expect(res.redirected).toEqual({ status: 302, url: `${FRONT}/launches` });
    expect(res.cookies.vgh_mobile).toBeUndefined();
  });

  it('falls back to "/" for an unsafe next', async () => {
    for (const next of ['//evil.test', '/\\evil.test', 'https://evil.test', undefined]) {
      const { res, call } = make('u1');
      await call({ code: 'c', next });
      expect(res.redirected.url).toBe(`${FRONT}/`);
    }
  });

  it('sets the connect marker only for mobile=connect', async () => {
    const a = make('u1');
    await a.call({ code: 'c', next: '/launches', mobile: 'connect' });
    expect(a.res.cookies.vgh_mobile.value).toBe('connect');
    const b = make('u1');
    await b.call({ code: 'c', next: '/launches', mobile: 'bogus' });
    expect(b.res.cookies.vgh_mobile).toBeUndefined();
  });

  it('sends a bad, expired or used code to /auth?error=handoff with no session', async () => {
    const { res, call, auth } = make(null);
    await call({ code: 'bad', next: '/launches' });
    expect(res.redirected).toEqual({ status: 302, url: `${FRONT}/auth?error=handoff` });
    expect(auth.startMobileSession).not.toHaveBeenCalled();
    expect(res.cookies.auth).toBeUndefined();
  });

  it('refuses a deactivated or disabled account (no session started)', async () => {
    const { res, call } = make('u1', null);
    await call({ code: 'c', next: '/launches' });
    expect(res.redirected.url).toBe(`${FRONT}/auth?error=handoff`);
    expect(res.cookies.auth).toBeUndefined();
  });

  it('never throws', async () => {
    const { res, call, auth } = make('u1');
    auth.startMobileSession.mockRejectedValue(new Error('db down'));
    await call({ code: 'c' });
    expect(res.redirected.url).toBe(`${FRONT}/auth?error=handoff`);
  });
});
