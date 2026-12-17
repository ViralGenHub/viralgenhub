import { generateSync } from 'otplib';

// the webauthn library is covered by its own tests; the rules here do not need it
jest.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: jest.fn(),
  generateRegistrationOptions: jest.fn(),
  verifyAuthenticationResponse: jest.fn(),
  verifyRegistrationResponse: jest.fn(),
}));
jest.mock('@gitroom/helpers/auth/auth.service', () => ({
  AuthService: {
    comparePassword: async (plain: string, hashed: string) =>
      hashed === `hashed:${plain}`,
  },
}));

import { SecurityService } from './security.service';
import { LOCKOUT_MS } from '@gitroom/helpers/auth/two.factor';

const T0 = Date.UTC(2026, 11, 14, 12, 0, 0);
const MIN = 60 * 1000;

// An in-memory stand-in for SecurityRepository, with the same atomic
// guarantees the real queries give (single use, step only moves forward).
class FakeRepo {
  users: Record<string, any> = {};
  sessions: Record<string, any> = {};
  orgs: Record<string, any> = {};
  passkeys: any[] = [];
  channels = 0;

  async getUserSecurity(id: string) {
    return this.users[id] ? { ...this.users[id] } : null;
  }
  async savePendingSecret(id: string, s: string) {
    this.users[id].twoFactorPendingSecret = s;
  }
  async enableTotp(id: string, secret: string, hashes: string[], step: number) {
    Object.assign(this.users[id], {
      twoFactorSecret: secret,
      twoFactorPendingSecret: null,
      twoFactorEnabledAt: new Date(),
      twoFactorRecoveryCodes: hashes,
      twoFactorLastStep: step,
      twoFactorFailedAttempts: 0,
      twoFactorLockedUntil: null,
    });
  }
  async disableTotp(id: string) {
    Object.assign(this.users[id], {
      twoFactorSecret: null,
      twoFactorEnabledAt: null,
      twoFactorRecoveryCodes: [],
      twoFactorLastStep: null,
    });
  }
  async replaceRecoveryCodes(id: string, h: string[]) {
    this.users[id].twoFactorRecoveryCodes = h;
  }
  async spendRecoveryCode(id: string, hash: string) {
    const list = this.users[id].twoFactorRecoveryCodes as string[];
    if (!list.includes(hash)) return false;
    this.users[id].twoFactorRecoveryCodes = list.filter((h) => h !== hash);
    return true;
  }
  async acceptTotpStep(id: string, step: number) {
    const last = this.users[id].twoFactorLastStep;
    if (last !== null && last !== undefined && last >= step) return false;
    this.users[id].twoFactorLastStep = step;
    return true;
  }
  async setLockState(id: string, s: any) {
    this.users[id].twoFactorFailedAttempts = s.failedAttempts;
    this.users[id].twoFactorLockedUntil = s.lockedUntil;
  }
  async bumpTokenVersion(id: string) {
    this.users[id].tokenVersion++;
  }
  async listPasskeys(id: string) {
    return this.passkeys.filter((p) => p.userId === id);
  }
  async countConnectedChannels(_orgId: string) {
    return this.channels;
  }
  async countPasskeys(id: string) {
    return this.passkeys.filter((p) => p.userId === id).length;
  }
  async createSession(d: any) {
    const row = { createdAt: new Date(), lastSeenAt: new Date(), revokedAt: null, stepUpAt: null, ...d };
    this.sessions[d.id] = row;
    return row;
  }
  async getSession(id: string) {
    return this.sessions[id] ? { ...this.sessions[id] } : null;
  }
  async touchSession(id: string) {
    this.sessions[id].lastSeenAt = new Date();
  }
  async markStepUp(id: string, at: Date) {
    this.sessions[id].stepUpAt = at;
  }
  async revokeSession(userId: string, id: string) {
    const s = this.sessions[id];
    if (!s || s.userId !== userId || s.revokedAt) return false;
    s.revokedAt = new Date();
    return true;
  }
  async revokeAllSessions(userId: string, except?: string) {
    const ids = Object.values(this.sessions)
      .filter((s: any) => s.userId === userId && !s.revokedAt && s.id !== except)
      .map((s: any) => s.id);
    ids.forEach((id) => (this.sessions[id].revokedAt = new Date()));
    return ids;
  }
  async listSessions(userId: string) {
    return Object.values(this.sessions).filter(
      (s: any) => s.userId === userId && !s.revokedAt
    );
  }
  async userHasAnyDeviceSession(userId: string) {
    return Object.values(this.sessions).some(
      (s: any) => s.userId === userId && s.deviceId
    );
  }
  async hasSeenDevice(userId: string, deviceId: string) {
    return Object.values(this.sessions).some(
      (s: any) => s.userId === userId && s.deviceId === deviceId
    );
  }
  async getOrgRequireTwoFactor(id: string) {
    return this.orgs[id] || null;
  }
  async setOrgRequireTwoFactor(id: string, since: Date | null) {
    this.orgs[id] = { id, requireTwoFactorSince: since };
  }
}

const newUser = (extra: any = {}) => ({
  id: 'u1',
  email: 'u1@example.test',
  password: 'hashed:correct horse',
  tokenVersion: 0,
  twoFactorSecret: null,
  twoFactorPendingSecret: null,
  twoFactorEnabledAt: null,
  twoFactorRecoveryCodes: [] as string[],
  twoFactorLastStep: null,
  twoFactorFailedAttempts: 0,
  twoFactorLockedUntil: null,
  ...extra,
});

const setup = async () => {
  process.env.JWT_SECRET = 'test-secret';
  delete process.env.TOKEN_ENCRYPTION_KEY;
  const repo = new FakeRepo();
  repo.users.u1 = newUser();
  const svc = new SecurityService(repo as any);
  const begin = await svc.beginTotpSetup('u1');
  const codeAt = (at: number) =>
    generateSync({ secret: begin.secret, epoch: Math.floor(at / 1000) });
  return { repo, svc, secret: begin.secret, codeAt, begin };
};

describe('SecurityService: TOTP setup', () => {
  it('gives the secret and an otpauth url, then enables 2FA on the first right code and shows 10 recovery codes once', async () => {
    const { repo, svc, codeAt, begin } = await setup();
    expect(begin.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const { recoveryCodes } = await svc.confirmTotpSetup('u1', codeAt(T0), T0);
    expect(recoveryCodes).toHaveLength(10);
    expect(repo.users.u1.twoFactorEnabledAt).toBeInstanceOf(Date);
    // stored as hashes only
    expect(repo.users.u1.twoFactorRecoveryCodes).toHaveLength(10);
    for (const c of recoveryCodes) {
      expect(repo.users.u1.twoFactorRecoveryCodes).not.toContain(c);
    }
  });

  it('refuses a wrong first code and does not enable', async () => {
    const { repo, svc, codeAt } = await setup();
    const good = codeAt(T0);
    await expect(
      svc.confirmTotpSetup('u1', good === '000000' ? '111111' : '000000', T0)
    ).rejects.toThrow();
    expect(repo.users.u1.twoFactorEnabledAt).toBeNull();
  });

  it('stores the secret with the repo existing encryption when a key is set', async () => {
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    const repo = new FakeRepo();
    repo.users.u1 = newUser();
    const svc = new SecurityService(repo as any);
    const { secret } = await svc.beginTotpSetup('u1');
    expect(repo.users.u1.twoFactorPendingSecret).toMatch(/^enc:v1:/);
    expect(repo.users.u1.twoFactorPendingSecret).not.toContain(secret);
    const code = generateSync({ secret, epoch: Math.floor(T0 / 1000) });
    await svc.confirmTotpSetup('u1', code, T0);
    expect(repo.users.u1.twoFactorSecret).toMatch(/^enc:v1:/);
    delete process.env.TOKEN_ENCRYPTION_KEY;
  });
});

describe('SecurityService: verifying a second factor', () => {
  const enrolled = async () => {
    const ctx = await setup();
    const { recoveryCodes } = await ctx.svc.confirmTotpSetup('u1', ctx.codeAt(T0), T0);
    return { ...ctx, recoveryCodes };
  };

  it('accepts a valid code once and refuses the same code again (replay within the window)', async () => {
    const { svc, codeAt } = await enrolled();
    const later = T0 + 31 * 1000;
    const code = codeAt(later);
    expect(await svc.verifySecondFactor('u1', { code }, later)).toBe(true);
    expect(await svc.verifySecondFactor('u1', { code }, later + 2000)).toBe(false);
  });

  it('refuses the code that was used to set 2FA up (it counts as spent)', async () => {
    const { svc, codeAt } = await enrolled();
    expect(await svc.verifySecondFactor('u1', { code: codeAt(T0) }, T0 + 1000)).toBe(false);
  });

  it('a recovery code works once and only once', async () => {
    const { svc, recoveryCodes, repo } = await enrolled();
    const code = recoveryCodes[0];
    expect(await svc.verifySecondFactor('u1', { recoveryCode: code }, T0)).toBe(true);
    expect(repo.users.u1.twoFactorRecoveryCodes).toHaveLength(9);
    expect(await svc.verifySecondFactor('u1', { recoveryCode: code }, T0)).toBe(false);
    // typed in capitals with a space is the same code
    expect(
      await svc.verifySecondFactor(
        'u1',
        { recoveryCode: recoveryCodes[1].toUpperCase().replace('-', ' ') },
        T0
      )
    ).toBe(true);
  });

  it('locks the user for 15 minutes after 5 wrong tries, even for the right code', async () => {
    const { svc, codeAt } = await enrolled();
    const t = T0 + 5 * MIN;
    for (let i = 0; i < 4; i++) {
      expect(await svc.verifySecondFactor('u1', { code: '000000' }, t)).toBe(false);
    }
    // the fifth wrong attempt is the one that locks
    await expect(
      svc.verifySecondFactor('u1', { code: '000000' }, t)
    ).rejects.toMatchObject({ status: 429 });
    // the correct code is refused while locked
    await expect(
      svc.verifySecondFactor('u1', { code: codeAt(t + MIN) }, t + MIN)
    ).rejects.toMatchObject({ status: 429 });
    // after 15 minutes it works again
    const after = t + LOCKOUT_MS + 1000;
    expect(await svc.verifySecondFactor('u1', { code: codeAt(after) }, after)).toBe(true);
  });

  it('a success clears the failure count', async () => {
    const { svc, codeAt, repo } = await enrolled();
    const t = T0 + 5 * MIN;
    await svc.verifySecondFactor('u1', { code: '000000' }, t);
    await svc.verifySecondFactor('u1', { code: '000000' }, t);
    expect(repo.users.u1.twoFactorFailedAttempts).toBe(2);
    expect(await svc.verifySecondFactor('u1', { code: codeAt(t) }, t)).toBe(true);
    expect(repo.users.u1.twoFactorFailedAttempts).toBe(0);
  });

  it('is false for a user without 2FA', async () => {
    const repo = new FakeRepo();
    repo.users.u2 = newUser({ id: 'u2' });
    const svc = new SecurityService(repo as any);
    expect(await svc.verifySecondFactor('u2', { code: '123456' }, T0)).toBe(false);
  });
});

describe('SecurityService: turning 2FA off', () => {
  it('needs the password and a current code', async () => {
    const { svc, repo, codeAt } = await (async () => {
      const ctx = await setup();
      await ctx.svc.confirmTotpSetup('u1', ctx.codeAt(T0), T0);
      return ctx;
    })();
    const t = T0 + 2 * MIN;
    await expect(
      svc.disableTotp('u1', { password: 'wrong', code: codeAt(t) }, t)
    ).rejects.toThrow('Wrong password');
    await expect(
      svc.disableTotp('u1', { password: 'correct horse', code: '000000' }, t)
    ).rejects.toThrow('not right');
    expect(repo.users.u1.twoFactorEnabledAt).not.toBeNull();
    const t2 = t + 40 * 1000;
    expect(
      await svc.disableTotp('u1', { password: 'correct horse', code: codeAt(t2) }, t2)
    ).toEqual({ disabled: true });
    expect(repo.users.u1.twoFactorEnabledAt).toBeNull();
    expect(repo.users.u1.twoFactorSecret).toBeNull();
  });

  it('a password-less account needs a fresh sign-in or step-up', async () => {
    const ctx = await setup();
    ctx.repo.users.u1.password = null;
    await ctx.svc.confirmTotpSetup('u1', ctx.codeAt(T0), T0);
    const t = T0 + 2 * MIN;
    await expect(
      ctx.svc.disableTotp('u1', { code: ctx.codeAt(t) }, t, false)
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await ctx.svc.disableTotp('u1', { code: ctx.codeAt(t) }, t, true)
    ).toEqual({ disabled: true });
  });
});

describe('SecurityService: sessions', () => {
  const meta = { userAgent: 'ua', ip: '1.1.1.1' };

  it('a revoked session is refused, and at once in this process (cache)', async () => {
    const { svc, repo } = await setup();
    await svc.createSession({ id: 'jti-1', userId: 'u1' });
    expect((await svc.checkSession('u1', 'jti-1', meta)).ok).toBe(true);
    await svc.revokeSession('u1', 'jti-1');
    expect((await svc.checkSession('u1', 'jti-1', meta)).ok).toBe(false);
    expect(repo.sessions['jti-1'].revokedAt).toBeInstanceOf(Date);
  });

  it('another process (cold cache) reads the revocation from the database', async () => {
    const { repo } = await setup();
    const a = new SecurityService(repo as any);
    const b = new SecurityService(repo as any);
    await a.createSession({ id: 'jti-2', userId: 'u1' });
    await a.revokeSession('u1', 'jti-2');
    expect((await b.checkSession('u1', 'jti-2', meta)).ok).toBe(false);
  });

  it('does not hit the database on every request (30 s cache)', async () => {
    const { svc, repo } = await setup();
    await svc.createSession({ id: 'jti-3', userId: 'u1' });
    const spy = jest.spyOn(repo, 'getSession');
    for (let i = 0; i < 20; i++) {
      await svc.checkSession('u1', 'jti-3', meta);
    }
    expect(spy).not.toHaveBeenCalled();
    // after the cache lapses it re-reads once
    await svc.checkSession('u1', 'jti-3', meta, Date.now() + 31 * 1000);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('a session of another user is refused', async () => {
    const { svc } = await setup();
    await svc.createSession({ id: 'jti-4', userId: 'u1' });
    const other = new SecurityService((svc as any)._repo);
    expect((await other.checkSession('someone-else', 'jti-4', meta)).ok).toBe(false);
  });

  it('a token with no row (signed before this release) gets one', async () => {
    const { svc, repo } = await setup();
    expect((await svc.checkSession('u1', 'l_abc', meta)).ok).toBe(true);
    expect(repo.sessions['l_abc']).toBeDefined();
  });

  it('"sign out everywhere else" keeps the current session only', async () => {
    const { svc } = await setup();
    await svc.createSession({ id: 'a', userId: 'u1' });
    await svc.createSession({ id: 'b', userId: 'u1' });
    await svc.createSession({ id: 'c', userId: 'u1' });
    expect(await svc.revokeOtherSessions('u1', 'b')).toEqual({ revoked: 2 });
    expect((await svc.checkSession('u1', 'b', meta)).ok).toBe(true);
    expect((await svc.checkSession('u1', 'a', meta)).ok).toBe(false);
    expect((await svc.checkSession('u1', 'c', meta)).ok).toBe(false);
    const list = await svc.listSessions('u1', 'b');
    expect(list).toHaveLength(1);
    expect(list[0].current).toBe(true);
  });

  it('sign out everywhere also moves the token version', async () => {
    const { svc, repo } = await setup();
    await svc.createSession({ id: 'a', userId: 'u1' });
    await svc.revokeAllSessions('u1');
    expect(repo.users.u1.tokenVersion).toBe(1);
  });
});

describe('SecurityService: step-up window', () => {
  it('9 minutes after a step-up is fine, 11 minutes is refused', async () => {
    const { svc } = await setup();
    await svc.createSession({ id: 's1', userId: 'u1' });
    await svc.markStepUp('s1', T0);
    expect(await svc.isStepUpFresh('s1', T0 + 9 * MIN)).toBe(true);
    expect(await svc.isStepUpFresh('s1', T0 + 11 * MIN)).toBe(false);
  });

  it('signing in counts as a step-up, and a revoked or unknown session never passes', async () => {
    const { svc } = await setup();
    await svc.createSession({ id: 's2', userId: 'u1' });
    expect(await svc.isStepUpFresh('s2')).toBe(true);
    await svc.revokeSession('u1', 's2');
    expect(await svc.isStepUpFresh('s2')).toBe(false);
    expect(await svc.isStepUpFresh('nope')).toBe(false);
    expect(await svc.isStepUpFresh(undefined)).toBe(false);
  });

  it('a step-up recorded by another process is picked up', async () => {
    const { repo } = await setup();
    const a = new SecurityService(repo as any);
    const b = new SecurityService(repo as any);
    await a.createSession({ id: 's3', userId: 'u1' });
    repo.sessions.s3.stepUpAt = new Date(T0 - 60 * MIN);
    // b has a stale answer cached
    expect(await b.isStepUpFresh('s3', T0)).toBe(false);
    await a.markStepUp('s3', T0);
    expect(await b.isStepUpFresh('s3', T0 + MIN)).toBe(true);
  });

  it('verifyForStepUp takes the password or a code', async () => {
    const { svc, codeAt } = await setup();
    await svc.confirmTotpSetup('u1', codeAt(T0), T0);
    expect(await svc.verifyForStepUp('u1', { password: 'correct horse' }, T0)).toBe(true);
    expect(await svc.verifyForStepUp('u1', { password: 'nope' }, T0)).toBe(false);
    const t = T0 + 60 * 1000;
    expect(await svc.verifyForStepUp('u1', { code: codeAt(t) }, t)).toBe(true);
  });
});

describe('SecurityService: new device', () => {
  it('first ever login is not "new"; a browser we have not seen is; a known one is not', async () => {
    const { svc } = await setup();
    // no history with device ids (account predates the feature, or first login)
    expect(await svc.isNewDevice('u1', undefined)).toBe(false);
    await svc.createSession({ id: 'x', userId: 'u1', deviceId: 'dev-1' });
    expect(await svc.isNewDevice('u1', 'dev-1')).toBe(false);
    expect(await svc.isNewDevice('u1', 'dev-2')).toBe(true);
    expect(await svc.isNewDevice('u1', undefined)).toBe(true);
  });
});

describe('SecurityService: workspace requirement', () => {
  it('turning it on twice does not restart the grace; off clears it', async () => {
    const { svc } = await setup();
    const first = await svc.setOrgRequirement('o1', true);
    await new Promise((r) => setTimeout(r, 5));
    const second = await svc.setOrgRequirement('o1', true);
    expect(second.requireTwoFactorSince).toEqual(first.requireTwoFactorSince);
    expect((await svc.setOrgRequirement('o1', false)).requireTwoFactorSince).toBeNull();
  });

  it('policyFor: day 6 allowed with the banner, day 8 blocked, staff forced', async () => {
    const { svc } = await setup();
    const since = new Date(T0);
    const user = { id: 'u1', isSuperAdmin: false, twoFactorEnabledAt: null };
    const day6 = await svc.policyFor(user, { requireTwoFactorSince: since }, T0 + 6.5 * 86400000);
    expect(day6).toMatchObject({ blocked: false, forceSetup: true, graceDaysLeft: 1 });
    const day8 = await svc.policyFor(user, { requireTwoFactorSince: since }, T0 + 8 * 86400000);
    expect(day8.blocked).toBe(true);
    const staff = await svc.policyFor({ id: 'u1', isSuperAdmin: true }, null, T0);
    expect(staff).toMatchObject({ adminBlocked: true, forceSetup: true });
    const enrolled = await svc.policyFor(
      { ...user, twoFactorEnabledAt: new Date() },
      { requireTwoFactorSince: since },
      T0 + 30 * 86400000
    );
    expect(enrolled.blocked).toBe(false);
  });

  it('a passkey counts as 2FA for the policy', async () => {
    const { svc, repo } = await setup();
    repo.passkeys.push({ id: 'p', userId: 'u1' });
    const p = await svc.policyFor(
      { id: 'u1', isSuperAdmin: true, twoFactorEnabledAt: null },
      null,
      T0
    );
    expect(p.adminBlocked).toBe(false);
    expect(p.satisfied).toBe(true);
  });

  it('nudgeFor: old account nudged, young quiet account not, 3 channels yes, enrolled never', async () => {
    const { svc, repo } = await setup();
    const policy = { forceSetup: false };
    const org = { id: 'o1' };
    const old = { id: 'u1', twoFactorEnabledAt: null, createdAt: new Date(T0 - 9 * 86400000) };
    const young = { id: 'u1', twoFactorEnabledAt: null, createdAt: new Date(T0 - 2 * 86400000) };
    expect(await svc.nudgeFor(old, org, policy, T0)).toEqual({ enabled: false, nudge: true });
    expect(await svc.nudgeFor(young, org, policy, T0)).toEqual({ enabled: false, nudge: false });
    repo.channels = 3;
    expect((await svc.nudgeFor(young, org, policy, T0)).nudge).toBe(true);
    expect(await svc.nudgeFor({ ...old, twoFactorEnabledAt: new Date() }, org, policy, T0)).toEqual({
      enabled: true,
      nudge: false,
    });
    expect((await svc.nudgeFor(old, org, { forceSetup: true }, T0)).nudge).toBe(false);
  });

  it('nudgeFor: a passkey counts as enabled', async () => {
    const { svc, repo } = await setup();
    repo.passkeys.push({ id: 'p', userId: 'u1' });
    const res = await svc.nudgeFor(
      { id: 'u1', twoFactorEnabledAt: null, createdAt: new Date(T0 - 30 * 86400000) },
      { id: 'o1' },
      { forceSetup: false },
      T0
    );
    expect(res).toEqual({ enabled: true, nudge: false });
  });
});
