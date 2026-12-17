import { sign } from 'jsonwebtoken';
import { generateSync } from 'otplib';
import {
  afterFailure,
  afterSuccess,
  checkTotp,
  countryFromHeaders,
  describeUserAgent,
  evaluateTwoFactorPolicy,
  shouldNudgeTwoFactor,
  generateRecoveryCodes,
  hashRecoveryCode,
  isLocked,
  isStepUpFresh,
  LOCKOUT_MS,
  looksLikeRecoveryCode,
  matchesAny,
  newTotpSecret,
  ADMIN_PATHS,
  BLOCKED_ALLOWED_PATHS,
  sessionKeyFor,
  stripSecurityFields,
  totpUri,
} from './two.factor';
import {
  isPurposeToken,
  PURPOSES,
  signPurposeToken,
  verifyPurposeToken,
} from './purpose.tokens';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 14, 12, 0, 0);

describe('TOTP', () => {
  const secret = newTotpSecret();
  const code = (at: number) =>
    generateSync({ secret, epoch: Math.floor(at / 1000) });

  it('accepts a valid code and returns its time step', () => {
    const res = checkTotp(secret, code(T0), null, T0);
    expect(res.ok).toBe(true);
  });

  it('rejects a wrong code, a malformed code and an empty secret', () => {
    const good = code(T0);
    const wrong = good === '000000' ? '111111' : '000000';
    expect(checkTotp(secret, wrong, null, T0).ok).toBe(false);
    expect(checkTotp(secret, '12345', null, T0).ok).toBe(false);
    expect(checkTotp(secret, 'abcdef', null, T0).ok).toBe(false);
    expect(checkTotp('', good, null, T0).ok).toBe(false);
  });

  it('accepts a code from the neighbouring 30 s step but not from 2 minutes ago', () => {
    expect(checkTotp(secret, code(T0 - 25000), null, T0).ok).toBe(true);
    expect(checkTotp(secret, code(T0 - 120000), null, T0).ok).toBe(false);
  });

  it('refuses a replay of the same code within its window', () => {
    const first = checkTotp(secret, code(T0), null, T0);
    expect(first.ok).toBe(true);
    const step = (first as { step: number }).step;
    // same code again (and an older one) once the step was spent
    expect(checkTotp(secret, code(T0), step, T0 + 5000).ok).toBe(false);
    expect(checkTotp(secret, code(T0 - 25000), step, T0).ok).toBe(false);
    // the next step's code is fine
    expect(checkTotp(secret, code(T0 + 30000), step, T0 + 30000).ok).toBe(true);
  });

  it('ignores spaces in the code and builds an otpauth uri', () => {
    const c = code(T0);
    expect(checkTotp(secret, `${c.slice(0, 3)} ${c.slice(3)}`, null, T0).ok).toBe(true);
    const uri = totpUri(secret, 'a@b.c', 'ViralGenHub');
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain(`secret=${secret}`);
  });
});

describe('recovery codes', () => {
  it('makes 10 distinct codes that look like a recovery code', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    codes.forEach((c) => expect(looksLikeRecoveryCode(c)).toBe(true));
  });

  it('hashes ignoring case and the dash, and never stores the code itself', () => {
    const [c] = generateRecoveryCodes(1);
    const h = hashRecoveryCode(c, 'pepper');
    expect(h).toBe(hashRecoveryCode(c.toUpperCase().replace('-', ' '), 'pepper'));
    expect(h).not.toContain(c.replace('-', ''));
    expect(hashRecoveryCode(c, 'other pepper')).not.toBe(h);
  });
});

describe('lockout', () => {
  it('locks for 15 minutes on the 5th wrong attempt, not before', () => {
    let state = afterSuccess();
    for (let i = 1; i <= 4; i++) {
      state = afterFailure(state, T0);
      expect(isLocked(state, T0)).toBe(false);
      expect(state.failedAttempts).toBe(i);
    }
    state = afterFailure(state, T0);
    expect(isLocked(state, T0)).toBe(true);
    expect(state.lockedUntil!.getTime()).toBe(T0 + LOCKOUT_MS);
    expect(isLocked(state, T0 + LOCKOUT_MS - 1)).toBe(true);
    expect(isLocked(state, T0 + LOCKOUT_MS)).toBe(false);
  });

  it('starts a fresh count once the lock has expired', () => {
    let state = afterSuccess();
    for (let i = 0; i < 5; i++) state = afterFailure(state, T0);
    const later = T0 + LOCKOUT_MS + 1000;
    const next = afterFailure(state, later);
    expect(next.failedAttempts).toBe(1);
    expect(isLocked(next, later)).toBe(false);
  });
});

describe('challenge token', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret';
  });

  it('lives 5 minutes, names a user, and is never a session', () => {
    expect(PURPOSES.twofactor.ttl).toBe('5m');
    const t = signPurposeToken('twofactor', { id: 'u1' });
    expect(verifyPurposeToken(t, 'twofactor')).toEqual({ id: 'u1' });
    // the auth middleware refuses anything with a purpose
    expect(isPurposeToken(verifyPurposeToken(t, 'twofactor'))).toBe(false);
    expect(isPurposeToken(JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()))).toBe(true);
    // and it is not accepted as another purpose
    expect(verifyPurposeToken(t, 'reset')).toBeNull();
  });

  it('is refused once expired', () => {
    const expired = sign({ id: 'u1', purpose: 'twofactor' }, 'test-secret', {
      expiresIn: -10,
    });
    expect(verifyPurposeToken(expired, 'twofactor')).toBeNull();
    // 6 minutes after it was signed
    const old = sign(
      { id: 'u1', purpose: 'twofactor', iat: Math.floor(Date.now() / 1000) - 360 },
      'test-secret',
      { expiresIn: '5m' }
    );
    expect(verifyPurposeToken(old, 'twofactor')).toBeNull();
  });
});

describe('step-up window (10 minutes)', () => {
  const at = new Date(T0);
  it('9 minutes is fresh, 11 minutes is refused, never is refused', () => {
    expect(isStepUpFresh(at, T0 + 9 * 60 * 1000)).toBe(true);
    expect(isStepUpFresh(at, T0 + 10 * 60 * 1000)).toBe(true);
    expect(isStepUpFresh(at, T0 + 11 * 60 * 1000)).toBe(false);
    expect(isStepUpFresh(null, T0)).toBe(false);
    expect(isStepUpFresh(undefined, T0)).toBe(false);
  });
});

describe('workspace "require 2FA" policy (7-day grace)', () => {
  const since = new Date(T0);
  const member = (daysLater: number, has = false) =>
    evaluateTwoFactorPolicy(
      { hasTwoFactor: has, isSuperAdmin: false, orgRequireSince: since },
      T0 + daysLater * DAY
    );

  it('day 0: allowed, banner says 7 days left, sent to setup', () => {
    const p = member(0);
    expect(p).toMatchObject({ reason: 'org', blocked: false, forceSetup: true, graceDaysLeft: 7 });
  });

  it('day 6: allowed with a banner (1 day left)', () => {
    const p = member(6.5);
    expect(p.blocked).toBe(false);
    expect(p.graceDaysLeft).toBe(1);
    expect(p.satisfied).toBe(false);
  });

  it('day 8: blocked until setup', () => {
    const p = member(8);
    expect(p.blocked).toBe(true);
    expect(p.graceDaysLeft).toBe(0);
  });

  it('exactly at day 7 the grace is over', () => {
    expect(member(7).blocked).toBe(true);
  });

  it('a member who set up 2FA is never blocked', () => {
    const p = member(30, true);
    expect(p.blocked).toBe(false);
    expect(p.satisfied).toBe(true);
    expect(p.forceSetup).toBe(false);
  });

  it('no flag, no requirement', () => {
    const p = evaluateTwoFactorPolicy(
      { hasTwoFactor: false, isSuperAdmin: false, orgRequireSince: null },
      T0
    );
    expect(p).toMatchObject({ reason: null, satisfied: true, blocked: false });
  });

  it('blocked users can still reach the setup endpoints only', () => {
    expect(matchesAny('/security/totp/begin', BLOCKED_ALLOWED_PATHS)).toBe(true);
    expect(matchesAny('/user/self', BLOCKED_ALLOWED_PATHS)).toBe(true);
    expect(matchesAny('/posts', BLOCKED_ALLOWED_PATHS)).toBe(false);
  });
});

describe('staff must have 2FA', () => {
  it('forced setup now, no grace, admin area refused', () => {
    const p = evaluateTwoFactorPolicy(
      { hasTwoFactor: false, isSuperAdmin: true, orgRequireSince: null },
      T0
    );
    expect(p).toMatchObject({
      reason: 'staff',
      forceSetup: true,
      adminBlocked: true,
      blocked: false,
      graceDaysLeft: null,
    });
    expect(matchesAny('/admin/users', ADMIN_PATHS)).toBe(true);
    expect(matchesAny('/user/impersonate', ADMIN_PATHS)).toBe(true);
    expect(matchesAny('/posts', ADMIN_PATHS)).toBe(false);
  });

  it('staff with 2FA reach the admin area', () => {
    const p = evaluateTwoFactorPolicy(
      { hasTwoFactor: true, isSuperAdmin: true, orgRequireSince: null },
      T0
    );
    expect(p.adminBlocked).toBe(false);
    expect(p.forceSetup).toBe(false);
  });

  it('staff are not given the org grace period even when the org flag is on', () => {
    const p = evaluateTwoFactorPolicy(
      { hasTwoFactor: false, isSuperAdmin: true, orgRequireSince: new Date(T0) },
      T0 + DAY
    );
    expect(p.graceDaysLeft).toBeNull();
    expect(p.adminBlocked).toBe(true);
  });
});

describe('small helpers', () => {
  it('uses the jti as session key, or a stable hash for an old token', () => {
    expect(sessionKeyFor({ jti: 'abc' }, 'tok')).toBe('abc');
    const legacy = sessionKeyFor({}, 'old-token');
    expect(legacy).toMatch(/^l_[0-9a-f]{32}$/);
    expect(sessionKeyFor(undefined, 'old-token')).toBe(legacy);
    expect(sessionKeyFor({}, 'other')).not.toBe(legacy);
  });

  it('strips every secret field and keeps the rest', () => {
    const out = stripSecurityFields({
      id: 'u',
      email: 'e',
      password: 'p',
      twoFactorSecret: 's',
      twoFactorPendingSecret: 's2',
      twoFactorRecoveryCodes: ['h'],
      twoFactorLastStep: 3,
      twoFactorFailedAttempts: 1,
      twoFactorLockedUntil: null,
      twoFactorEnabledAt: new Date(),
    });
    expect(Object.keys(out).sort()).toEqual(['email', 'id', 'twoFactorEnabledAt']);
  });

  it('describes a browser and reads an edge country header', () => {
    expect(
      describeUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
      )
    ).toBe('Chrome on macOS');
    expect(countryFromHeaders({ 'cf-ipcountry': 'gb' })).toBe('GB');
    expect(countryFromHeaders({ 'cf-ipcountry': 'XX' })).toBeNull();
    expect(countryFromHeaders({})).toBeNull();
  });
});

describe('shouldNudgeTwoFactor', () => {
  const base = {
    hasTwoFactor: false,
    forceSetup: false,
    accountCreatedAt: new Date(T0 - 8 * DAY),
    connectedChannels: 0,
  };
  it('nudges an account at least 7 days old', () => {
    expect(shouldNudgeTwoFactor(base, T0)).toBe(true);
    expect(
      shouldNudgeTwoFactor({ ...base, accountCreatedAt: new Date(T0 - 7 * DAY) }, T0)
    ).toBe(true);
  });
  it('leaves a new account with few channels alone', () => {
    const fresh = { ...base, accountCreatedAt: new Date(T0 - 6 * DAY), connectedChannels: 2 };
    expect(shouldNudgeTwoFactor(fresh, T0)).toBe(false);
  });
  it('nudges a new account once it has 3 connected channels', () => {
    const fresh = { ...base, accountCreatedAt: new Date(T0 - DAY), connectedChannels: 3 };
    expect(shouldNudgeTwoFactor(fresh, T0)).toBe(true);
  });
  it('never nudges someone who has 2FA or is already forced', () => {
    expect(shouldNudgeTwoFactor({ ...base, hasTwoFactor: true }, T0)).toBe(false);
    expect(shouldNudgeTwoFactor({ ...base, forceSetup: true }, T0)).toBe(false);
  });
  it('does not nudge when the account age is unknown and channels are few', () => {
    expect(shouldNudgeTwoFactor({ ...base, accountCreatedAt: null }, T0)).toBe(false);
  });
  it('agrees with the policy: staff and org-required users are forced, not nudged', () => {
    const staff = evaluateTwoFactorPolicy({ hasTwoFactor: false, isSuperAdmin: true, orgRequireSince: null }, T0);
    expect(shouldNudgeTwoFactor({ ...base, forceSetup: staff.forceSetup }, T0)).toBe(false);
    const plain = evaluateTwoFactorPolicy({ hasTwoFactor: false, isSuperAdmin: false, orgRequireSince: null }, T0);
    expect(plain.forceSetup).toBe(false);
    expect(shouldNudgeTwoFactor({ ...base, forceSetup: plain.forceSetup }, T0)).toBe(true);
  });
});
