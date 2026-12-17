import crypto from 'crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';

// ViralGenHub security phase B5a: the pure rules of two-factor sign-in. No
// database, no Nest, no clock of its own (every function takes `now`), so each
// rule is covered by a plain unit test. The services that persist state live in
// libraries/nestjs-libraries/.../security/.

// ---------------------------------------------------------------------------
// TOTP (RFC 6238, 6 digits, 30 s). A code from the previous or next 30-second
// step is accepted (clock drift), and a time step can be used once.
// ---------------------------------------------------------------------------
export const TOTP_TOLERANCE_SECONDS = 30;

export const newTotpSecret = () => generateSecret();

export const totpUri = (secret: string, accountName: string, issuer: string) =>
  generateURI({ issuer, label: accountName, secret });

export type TotpCheck = { ok: true; step: number } | { ok: false };

// `lastStep` is the last time step this user already spent. A code whose step
// is not strictly newer is a replay and is refused, even though it is a
// correct code for the clock.
export const checkTotp = (
  secret: string,
  token: string,
  lastStep: number | null | undefined,
  now = Date.now()
): TotpCheck => {
  const code = (token || '').replace(/\s+/g, '');
  if (!secret || !/^\d{6}$/.test(code)) {
    return { ok: false };
  }
  try {
    const res = verifySync({
      secret,
      token: code,
      epoch: Math.floor(now / 1000),
      epochTolerance: TOTP_TOLERANCE_SECONDS,
    }) as { valid: boolean; timeStep?: number };
    if (!res.valid || typeof res.timeStep !== 'number') {
      return { ok: false };
    }
    if (typeof lastStep === 'number' && res.timeStep <= lastStep) {
      return { ok: false };
    }
    return { ok: true, step: res.timeStep };
  } catch {
    return { ok: false };
  }
};

// ---------------------------------------------------------------------------
// Recovery codes: 10 single-use codes shown once. Stored only as HMAC-SHA256
// with a server-side pepper (the codes carry 50 bits of randomness, so a fast
// peppered hash is the right tool; bcrypt would only slow every login check).
// ---------------------------------------------------------------------------
export const RECOVERY_CODE_COUNT = 10;
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o/1/l/i

export const generateRecoveryCodes = (count = RECOVERY_CODE_COUNT) =>
  Array.from({ length: count }, () => {
    const bytes = crypto.randomBytes(10);
    const chars = Array.from(
      bytes,
      (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]
    ).join('');
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });

export const normalizeRecoveryCode = (code: string) =>
  (code || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const hashRecoveryCode = (code: string, pepper: string) =>
  crypto
    .createHmac('sha256', pepper)
    .update(normalizeRecoveryCode(code))
    .digest('hex');

export const looksLikeRecoveryCode = (code: string) =>
  normalizeRecoveryCode(code).length === 10;

// ---------------------------------------------------------------------------
// Lockout: 5 wrong second-factor attempts lock the user for 15 minutes. The
// counter is per user (not per IP) so a botnet cannot walk the 6-digit space.
// ---------------------------------------------------------------------------
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

export type LockState = {
  failedAttempts: number;
  lockedUntil: Date | null;
};

export const isLocked = (state: LockState, now = Date.now()) =>
  !!state.lockedUntil && state.lockedUntil.getTime() > now;

export const minutesLeft = (state: LockState, now = Date.now()) =>
  state.lockedUntil
    ? Math.max(1, Math.ceil((state.lockedUntil.getTime() - now) / 60000))
    : 0;

// The state after one more wrong attempt. An expired lock starts a fresh count.
export const afterFailure = (
  state: LockState,
  now = Date.now()
): LockState => {
  const expired = !!state.lockedUntil && state.lockedUntil.getTime() <= now;
  const attempts = (expired ? 0 : state.failedAttempts) + 1;
  return attempts >= MAX_FAILED_ATTEMPTS
    ? { failedAttempts: 0, lockedUntil: new Date(now + LOCKOUT_MS) }
    : { failedAttempts: attempts, lockedUntil: expired ? null : state.lockedUntil };
};

export const afterSuccess = (): LockState => ({
  failedAttempts: 0,
  lockedUntil: null,
});

// ---------------------------------------------------------------------------
// Step-up: a sensitive action needs the user to have re-proved who they are
// within the last 10 minutes.
// ---------------------------------------------------------------------------
export const STEP_UP_WINDOW_MS = 10 * 60 * 1000;

export const isStepUpFresh = (
  stepUpAt: Date | null | undefined,
  now = Date.now()
) => !!stepUpAt && now - stepUpAt.getTime() <= STEP_UP_WINDOW_MS;

// ---------------------------------------------------------------------------
// Who must have two-factor, and until when.
//   - an Owner/Admin can require it for a whole workspace; members get a
//     7-day grace from the moment it was turned on, with a banner counting the
//     days down, then the app is blocked until they set it up;
//   - staff (platform super admins) must always have it: forced setup at the
//     next login, no grace, and the /admin area refuses them until they do.
// ---------------------------------------------------------------------------
export const ORG_GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export type TwoFactorPolicy = {
  // null = nothing is required of this user
  reason: 'org' | 'staff' | null;
  // the user has nothing to set up (already enrolled, or nothing required)
  satisfied: boolean;
  // the whole app is refused until setup (org flag, grace over)
  blocked: boolean;
  // the /admin area (and impersonation) is refused (staff without 2FA)
  adminBlocked: boolean;
  // send the user to the setup page now
  forceSetup: boolean;
  // org grace only: whole days left (1 = last day), null otherwise
  graceDaysLeft: number | null;
  graceEndsAt: Date | null;
};

export const evaluateTwoFactorPolicy = (
  input: {
    hasTwoFactor: boolean;
    isSuperAdmin: boolean;
    orgRequireSince: Date | null | undefined;
  },
  now = Date.now()
): TwoFactorPolicy => {
  const none: TwoFactorPolicy = {
    reason: null,
    satisfied: true,
    blocked: false,
    adminBlocked: false,
    forceSetup: false,
    graceDaysLeft: null,
    graceEndsAt: null,
  };

  if (input.hasTwoFactor) {
    return {
      ...none,
      reason: input.isSuperAdmin
        ? 'staff'
        : input.orgRequireSince
        ? 'org'
        : null,
    };
  }

  if (input.isSuperAdmin) {
    return {
      ...none,
      reason: 'staff',
      satisfied: false,
      adminBlocked: true,
      forceSetup: true,
    };
  }

  if (input.orgRequireSince) {
    const graceEndsAt = new Date(
      input.orgRequireSince.getTime() + ORG_GRACE_DAYS * DAY_MS
    );
    const msLeft = graceEndsAt.getTime() - now;
    const blocked = msLeft <= 0;
    return {
      ...none,
      reason: 'org',
      satisfied: false,
      blocked,
      forceSetup: true,
      graceDaysLeft: blocked ? 0 : Math.ceil(msLeft / DAY_MS),
      graceEndsAt,
    };
  }

  return none;
};

// ---------------------------------------------------------------------------
// Soft nudge (Joseph, 17 Dec 2026): two-factor is not mandatory, so a person
// without it is only asked, never forced. The ask starts once the account has
// had time to matter: 7 days old, or a workspace with 3+ connected channels.
// People the policy already forces (staff, workspace "require 2FA") get their
// own banner, not this nudge.
// ---------------------------------------------------------------------------
export const NUDGE_MIN_ACCOUNT_DAYS = 7;
export const NUDGE_MIN_CHANNELS = 3;

export const shouldNudgeTwoFactor = (
  input: {
    hasTwoFactor: boolean;
    forceSetup: boolean;
    accountCreatedAt: Date | null | undefined;
    connectedChannels: number;
  },
  now = Date.now()
): boolean => {
  if (input.hasTwoFactor || input.forceSetup) {
    return false;
  }
  if (input.connectedChannels >= NUDGE_MIN_CHANNELS) {
    return true;
  }
  return (
    !!input.accountCreatedAt &&
    now - input.accountCreatedAt.getTime() >= NUDGE_MIN_ACCOUNT_DAYS * DAY_MS
  );
};

// What a blocked (grace over) user may still call, so they can finish setup.
export const BLOCKED_ALLOWED_PATHS = [
  /^\/security(\/|$)/,
  /^\/user\/self(\/|$)/,
  /^\/user\/logout(\/|$)/,
  /^\/user\/organizations(\/|$)/,
  /^\/user\/switch-org(\/|$)/,
];

// Paths a staff member without 2FA is refused.
export const ADMIN_PATHS = [
  /^\/admin(\/|$)/,
  /^\/user\/impersonate(\/|$)/,
  /^\/user\/switch(\/|$)/,
];

export const matchesAny = (path: string, list: RegExp[]) =>
  list.some((re) => re.test(path));

// ---------------------------------------------------------------------------
// Session ids. Tokens signed from this release carry a `jti`. A token signed
// before it has none, so it gets a stable id derived from the token itself.
// ---------------------------------------------------------------------------
export const sessionKeyFor = (
  payload: { jti?: unknown } | null | undefined,
  rawToken: string
) =>
  typeof payload?.jti === 'string' && payload.jti
    ? payload.jti
    : 'l_' +
      crypto.createHash('sha256').update(rawToken).digest('hex').slice(0, 32);

// A short readable label for a user agent, for the sessions list and email.
export const describeUserAgent = (ua: string | null | undefined) => {
  const s = ua || '';
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera/.test(s)
    ? 'Opera'
    : /Firefox\//.test(s)
    ? 'Firefox'
    : /Chrome\//.test(s)
    ? 'Chrome'
    : /Safari\//.test(s)
    ? 'Safari'
    : s
    ? 'Browser'
    : 'Unknown browser';
  const os = /iPhone|iPad/.test(s)
    ? 'iOS'
    : /Android/.test(s)
    ? 'Android'
    : /Windows/.test(s)
    ? 'Windows'
    : /Mac OS X|Macintosh/.test(s)
    ? 'macOS'
    : /Linux/.test(s)
    ? 'Linux'
    : '';
  return os ? `${browser} on ${os}` : browser;
};

// ---------------------------------------------------------------------------
// Fields that must never leave the server inside a JWT, a /user/self reply or
// req.user. Returns a copy without them.
// ---------------------------------------------------------------------------
export const SECURITY_SECRET_FIELDS = [
  'password',
  'twoFactorSecret',
  'twoFactorPendingSecret',
  'twoFactorRecoveryCodes',
  'twoFactorLastStep',
  'twoFactorFailedAttempts',
  'twoFactorLockedUntil',
] as const;

export const stripSecurityFields = <T extends Record<string, any>>(user: T) => {
  const copy: Record<string, any> = { ...user };
  for (const f of SECURITY_SECRET_FIELDS) {
    delete copy[f];
  }
  return copy as Omit<T, (typeof SECURITY_SECRET_FIELDS)[number]>;
};

// Cookies written by the server (both httpOnly).
export const DEVICE_COOKIE = 'vgh_device';
export const TRUST_COOKIE = 'vgh_trust';
export const TRUST_DEVICE_DAYS = 30;

// Country from an edge header if the platform in front of us sets one
// (Cloudflare, Vercel, CloudFront). No lookup of our own: null when absent.
export const countryFromHeaders = (
  headers: Record<string, string | string[] | undefined>
) => {
  const raw =
    headers['cf-ipcountry'] ||
    headers['x-vercel-ip-country'] ||
    headers['cloudfront-viewer-country'];
  const code = (Array.isArray(raw) ? raw[0] : raw || '').toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== 'XX' ? code : null;
};
