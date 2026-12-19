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
import { clearMobileMarker, setMobileMarker } from '@gitroom/backend/services/auth/mobile.marker';

const FRONT = 'https://app.test';

type Who = { userId: string; organizationId: string | null } | null;

const make = (
  who: Who,
  session: any = { jwt: 'jwt1', deviceId: 'dev1' },
  member: string | null = 'org1'
) => {
  const mobile: any = {
    redeemLogin: jest.fn(async () => who),
    continueConnect: jest.fn(async () => who),
    peekConnect: jest.fn(async () => (who ? { email: 'j***@gmail.com', workspace: 'Acme' } : null)),
    workspaceIfMember: jest.fn(async () => member),
  };
  const auth: any = { startMobileSession: jest.fn(async () => session) };
  const controller = new AuthController(auth, {} as any, mobile);
  const res: any = {
    cookies: {} as Record<string, any>,
    cleared: {} as Record<string, any>,
    redirected: null as any,
    cookie(name: string, value: string, opts: any) {
      this.cookies[name] = { value, opts };
    },
    clearCookie(name: string, opts: any) {
      this.cleared[name] = opts;
    },
    setHeader: jest.fn(),
    header: jest.fn(),
    redirect(status: number, url: string) {
      this.redirected = { status, url };
    },
  };
  const req: any = { headers: {}, cookies: {} };
  const redeem = (q: { code?: string; verifier?: string; next?: string }) =>
    controller.mobileRedeem(req, q.code as any, q.verifier as any, q.next as any, res, '1.2.3.4', 'UA');
  const peek = (code?: string) => controller.mobilePeek(code as any, res);
  const cont = (code?: string, next?: string) =>
    controller.mobileContinue(req, code as any, next as any, res, '1.2.3.4', 'UA');
  return { controller, mobile, auth, res, redeem, peek, cont };
};

const WHO = { userId: 'u1', organizationId: 'org1' };

describe('GET /auth/mobile/redeem (login)', () => {
  beforeEach(() => {
    process.env.FRONTEND_URL = FRONT;
  });

  it('passes the verifier on, signs in with the password-login cookie, sets showorg and goes to next', async () => {
    const { res, redeem, auth, mobile } = make(WHO);
    await redeem({ code: 'c', verifier: 'v', next: '/launches' });
    expect(mobile.redeemLogin).toHaveBeenCalledWith('c', 'v');
    expect(auth.startMobileSession).toHaveBeenCalledWith('u1', expect.objectContaining({ ip: '1.2.3.4', userAgent: 'UA' }));
    expect(res.cookies.auth.value).toBe('jwt1');
    expect(res.cookies.auth.opts.httpOnly).toBe(true);
    expect(res.cookies.auth.opts.secure).toBe(true);
    expect(res.cookies.vgh_device.value).toBe('dev1');
    expect(res.cookies.showorg.value).toBe('org1');
    expect(res.cookies.showorg.opts.httpOnly).toBe(true);
    expect(res.cookies.showorg.opts.sameSite).toBe('lax');
    expect(res.redirected).toEqual({ status: 302, url: `${FRONT}/launches` });
    expect(res.cookies.vgh_mobile).toBeUndefined();
  });

  it('sets no showorg when the user is no longer a member', async () => {
    const { res, redeem } = make(WHO, undefined, null);
    await redeem({ code: 'c', verifier: 'v', next: '/launches' });
    expect(res.cookies.auth.value).toBe('jwt1');
    expect(res.cookies.showorg).toBeUndefined();
  });

  it('falls back to "/" for an unsafe next', async () => {
    for (const next of ['//evil.test', '/\\evil.test', 'https://evil.test', undefined]) {
      const { res, redeem } = make(WHO);
      await redeem({ code: 'c', verifier: 'v', next });
      expect(res.redirected.url).toBe(`${FRONT}/`);
    }
  });

  it('a refused code (wrong verifier, connect code, used, expired) goes to /auth?error=handoff with no session', async () => {
    const { res, redeem, auth } = make(null);
    await redeem({ code: 'bad', verifier: 'v', next: '/launches' });
    expect(res.redirected).toEqual({ status: 302, url: `${FRONT}/auth?error=handoff` });
    expect(auth.startMobileSession).not.toHaveBeenCalled();
    expect(res.cookies.auth).toBeUndefined();
  });

  it('refuses a deactivated or disabled account (no session started)', async () => {
    const { res, redeem } = make(WHO, null);
    await redeem({ code: 'c', verifier: 'v', next: '/launches' });
    expect(res.redirected.url).toBe(`${FRONT}/auth?error=handoff`);
    expect(res.cookies.auth).toBeUndefined();
  });

  it('never throws', async () => {
    const { res, redeem, auth } = make(WHO);
    auth.startMobileSession.mockRejectedValue(new Error('db down'));
    await redeem({ code: 'c', verifier: 'v' });
    expect(res.redirected.url).toBe(`${FRONT}/auth?error=handoff`);
  });
});

describe('POST /auth/mobile/peek and /auth/mobile/continue (connect)', () => {
  beforeEach(() => {
    process.env.FRONTEND_URL = FRONT;
  });

  it('peek returns the masked email and workspace and starts no session', async () => {
    const { peek, auth, mobile } = make(WHO);
    expect(await peek('code')).toEqual({ email: 'j***@gmail.com', workspace: 'Acme' });
    expect(mobile.peekConnect).toHaveBeenCalledWith('code');
    expect(auth.startMobileSession).not.toHaveBeenCalled();
  });

  it('peek answers 404 for an invalid code', async () => {
    const { peek } = make(null);
    await expect(peek('bad')).rejects.toMatchObject({ status: 404 });
  });

  it('continue starts the session, sets showorg and the connect marker and returns a safe path (JSON)', async () => {
    const { cont, res, auth } = make(WHO);
    expect(await cont('code', '/integrations/social/x')).toEqual({ next: '/integrations/social/x' });
    expect(auth.startMobileSession).toHaveBeenCalledWith('u1', expect.anything());
    expect(res.cookies.auth.value).toBe('jwt1');
    expect(res.cookies.showorg.value).toBe('org1');
    expect(res.cookies.vgh_mobile.value).toBe('connect');
    expect(res.cookies.vgh_mobile.opts).toMatchObject({ path: '/', maxAge: 600000, httpOnly: false, sameSite: 'lax' });
    expect(res.redirected).toBeNull();
  });

  it('continue returns "/" for an unsafe next', async () => {
    const { cont } = make(WHO);
    expect(await cont('code', '//evil.test')).toEqual({ next: '/' });
  });

  it('continue sets no showorg for a non-member and 404s for a refused code or account', async () => {
    const a = make(WHO, undefined, null);
    await a.cont('code', '/launches');
    expect(a.res.cookies.showorg).toBeUndefined();
    const b = make(null);
    await expect(b.cont('code', '/launches')).rejects.toMatchObject({ status: 404 });
    expect(b.res.cookies.auth).toBeUndefined();
    const c = make(WHO, null);
    await expect(c.cont('code', '/launches')).rejects.toMatchObject({ status: 404 });
    expect(c.res.cookies.vgh_mobile).toBeUndefined();
  });
});

describe('marker cookie set and clear use the same attributes', () => {
  it('clears with the same path, domain, sameSite and secure it sets with', () => {
    process.env.FRONTEND_URL = 'https://app.example.com';
    const { res } = make(WHO);
    setMobileMarker(res, 'connect');
    clearMobileMarker(res);
    const set = res.cookies.vgh_mobile.opts;
    const cleared = res.cleared.vgh_mobile;
    for (const k of ['domain', 'path', 'sameSite', 'secure', 'httpOnly']) {
      expect(cleared[k]).toEqual(set[k]);
    }
    expect(set.domain).toBe('.example.com');
  });
});
