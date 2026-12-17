import { HttpException, Injectable } from '@nestjs/common';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { SecurityRepository } from '@gitroom/nestjs-libraries/database/prisma/security/security.repository';
import {
  decryptToken,
  encryptToken,
} from '@gitroom/helpers/auth/token.encryption';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import {
  afterFailure,
  afterSuccess,
  checkTotp,
  describeUserAgent,
  evaluateTwoFactorPolicy,
  NUDGE_MIN_ACCOUNT_DAYS,
  shouldNudgeTwoFactor,
  generateRecoveryCodes,
  hashRecoveryCode,
  isLocked,
  isStepUpFresh,
  looksLikeRecoveryCode,
  minutesLeft,
  newTotpSecret,
  totpUri,
  TwoFactorPolicy,
} from '@gitroom/helpers/auth/two.factor';

const SESSION_CACHE_MS = 30 * 1000;
const LAST_SEEN_WRITE_MS = 5 * 60 * 1000;
const PASSKEY_CACHE_MS = 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE = 10000;

type SessionState = {
  revoked: boolean;
  stepUpAt: Date | null;
  checkedAt: number;
  lastSeenWrittenAt: number;
};

export const lockedError = (minutes: number) =>
  new HttpException(
    {
      code: 'TWO_FACTOR_LOCKED',
      msg: `Too many wrong codes. Try again in ${minutes} minute${
        minutes === 1 ? '' : 's'
      }.`,
      minutes,
    },
    429
  );

const pepper = () => process.env.JWT_SECRET || '';

export const webauthnConfig = () => {
  const frontend = process.env.FRONTEND_URL || 'http://localhost:4200';
  const url = new URL(frontend);
  return {
    rpID: url.hostname,
    origin: url.origin,
    rpName: process.env.EMAIL_FROM_NAME || 'ViralGenHub',
  };
};

// Security phase B5a. Everything that has a rule (TOTP, recovery codes,
// lockout, passkeys, sessions, step-up, the workspace requirement); the
// queries are in SecurityRepository.
@Injectable()
export class SecurityService {
  private _sessions = new Map<string, SessionState>();
  private _passkeyCount = new Map<string, { n: number; at: number }>();

  constructor(private _repo: SecurityRepository) {}

  // ---- status ---------------------------------------------------------------
  async status(userId: string) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u) {
      throw new HttpException('User not found', 404);
    }
    const passkeys = await this._repo.listPasskeys(userId);
    return {
      totpEnabled: !!u.twoFactorEnabledAt,
      enabledAt: u.twoFactorEnabledAt,
      recoveryCodesLeft: u.twoFactorRecoveryCodes.length,
      hasPassword: !!u.password,
      passkeys: passkeys.map((p) => ({
        id: p.id,
        name: p.name,
        createdAt: p.createdAt,
        lastUsedAt: p.lastUsedAt,
      })),
    };
  }

  async getSecondFactors(userId: string) {
    const u = await this._repo.getUserSecurity(userId);
    const passkeys = await this._repo.countPasskeys(userId);
    return {
      totp: !!u?.twoFactorEnabledAt,
      passkeys,
      any: !!u?.twoFactorEnabledAt || passkeys > 0,
    };
  }

  // ---- lockout -----------------------------------------------------------------
  async assertNotLocked(userId: string, now = Date.now()) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u) {
      return;
    }
    const lock = {
      failedAttempts: u.twoFactorFailedAttempts,
      lockedUntil: u.twoFactorLockedUntil,
    };
    if (isLocked(lock, now)) {
      throw lockedError(minutesLeft(lock, now));
    }
  }

  // one more wrong attempt; throws when it is the one that locks the user
  async recordFailure(userId: string, now = Date.now()) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u) {
      return;
    }
    const next = afterFailure(
      {
        failedAttempts: u.twoFactorFailedAttempts,
        lockedUntil: u.twoFactorLockedUntil,
      },
      now
    );
    await this._repo.setLockState(userId, next);
    if (isLocked(next, now)) {
      throw lockedError(minutesLeft(next, now));
    }
  }

  private async recordSuccess(u: {
    id: string;
    twoFactorFailedAttempts: number;
    twoFactorLockedUntil: Date | null;
  }) {
    if (u.twoFactorFailedAttempts || u.twoFactorLockedUntil) {
      await this._repo.setLockState(u.id, afterSuccess());
    }
  }

  // ---- second factor check (code or recovery code) ------------------------------
  // true = accepted. false = wrong (counted). Throws TWO_FACTOR_LOCKED when the
  // user is locked, or this attempt was the fifth wrong one.
  async verifySecondFactor(
    userId: string,
    input: { code?: string; recoveryCode?: string },
    now = Date.now()
  ) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u || !u.twoFactorEnabledAt || !u.twoFactorSecret) {
      return false;
    }
    const lock = {
      failedAttempts: u.twoFactorFailedAttempts,
      lockedUntil: u.twoFactorLockedUntil,
    };
    if (isLocked(lock, now)) {
      throw lockedError(minutesLeft(lock, now));
    }

    let ok = false;
    if (input.code) {
      const check = checkTotp(
        decryptToken(u.twoFactorSecret),
        input.code,
        u.twoFactorLastStep,
        now
      );
      if (check.ok) {
        ok = await this._repo.acceptTotpStep(userId, check.step);
      }
    } else if (input.recoveryCode && looksLikeRecoveryCode(input.recoveryCode)) {
      ok = await this._repo.spendRecoveryCode(
        userId,
        hashRecoveryCode(input.recoveryCode, pepper())
      );
    }

    if (!ok) {
      await this.recordFailure(userId, now);
      return false;
    }
    await this.recordSuccess(u);
    return true;
  }

  // ---- TOTP setup -----------------------------------------------------------------
  async beginTotpSetup(userId: string) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u) {
      throw new HttpException('User not found', 404);
    }
    if (u.twoFactorEnabledAt) {
      throw new HttpException('Authenticator app is already set up', 400);
    }
    const secret = newTotpSecret();
    await this._repo.savePendingSecret(userId, encryptToken(secret) as string);
    const issuer = process.env.EMAIL_FROM_NAME || 'ViralGenHub';
    return { secret, otpauthUrl: totpUri(secret, u.email, issuer) };
  }

  // confirms the first code, switches 2FA on and returns the recovery codes
  // (the only time they exist in clear)
  async confirmTotpSetup(userId: string, code: string, now = Date.now()) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u || !u.twoFactorPendingSecret) {
      throw new HttpException('Start the setup first', 400);
    }
    if (u.twoFactorEnabledAt) {
      throw new HttpException('Authenticator app is already set up', 400);
    }
    await this.assertNotLocked(userId, now);
    const secret = decryptToken(u.twoFactorPendingSecret);
    const check = checkTotp(secret, code, null, now);
    if (!check.ok) {
      await this.recordFailure(userId, now);
      throw new HttpException('That code is not right. Try the next one.', 400);
    }
    const codes = generateRecoveryCodes();
    await this._repo.enableTotp(
      userId,
      encryptToken(secret) as string,
      codes.map((c) => hashRecoveryCode(c, pepper())),
      check.step
    );
    return { recoveryCodes: codes };
  }

  async regenerateRecoveryCodes(userId: string) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u?.twoFactorEnabledAt) {
      throw new HttpException('Set up the authenticator app first', 400);
    }
    const codes = generateRecoveryCodes();
    await this._repo.replaceRecoveryCodes(
      userId,
      codes.map((c) => hashRecoveryCode(c, pepper()))
    );
    return { recoveryCodes: codes };
  }

  // Turning 2FA off needs a current code (or recovery code) AND the password
  // when the account has one. Password-less (OAuth) accounts are covered by the
  // step-up guard on the route (a sign-in within the last 10 minutes).
  async disableTotp(
    userId: string,
    input: { password?: string; code?: string; recoveryCode?: string },
    now = Date.now(),
    stepUpFresh = true
  ) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u?.twoFactorEnabledAt) {
      return { disabled: true };
    }
    await this.assertNotLocked(userId, now);
    if (!u.password && !stepUpFresh) {
      throw new HttpException(
        { code: 'STEP_UP_REQUIRED', msg: 'Confirm it is you to continue.' },
        403
      );
    }
    if (u.password) {
      const passwordOk =
        !!input.password &&
        (await AuthChecker.comparePassword(input.password, u.password));
      if (!passwordOk) {
        await this.recordFailure(userId, now);
        throw new HttpException('Wrong password', 400);
      }
    }
    if (!(await this.verifySecondFactor(userId, input, now))) {
      throw new HttpException('That code is not right', 400);
    }
    await this._repo.disableTotp(userId);
    return { disabled: true };
  }

  // password or code or recovery code, for the step-up route
  async verifyForStepUp(
    userId: string,
    input: { password?: string; code?: string; recoveryCode?: string },
    now = Date.now()
  ) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u) {
      return false;
    }
    if (input.code || input.recoveryCode) {
      return this.verifySecondFactor(userId, input, now);
    }
    if (input.password && u.password) {
      await this.assertNotLocked(userId, now);
      if (await AuthChecker.comparePassword(input.password, u.password)) {
        return true;
      }
      await this.recordFailure(userId, now);
    }
    return false;
  }

  // ---- passkeys ---------------------------------------------------------------------
  async passkeyRegistrationOptions(userId: string) {
    const u = await this._repo.getUserSecurity(userId);
    if (!u) {
      throw new HttpException('User not found', 404);
    }
    const { rpID, rpName } = webauthnConfig();
    const existing = await this._repo.listPasskeys(userId);
    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: u.email,
      userID: new TextEncoder().encode(u.id),
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({
        id: p.credentialId,
        transports: p.transports as any,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });
    const row = await this._repo.createChallenge({
      userId,
      kind: 'register',
      challenge: options.challenge,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    });
    return { options, challengeId: row.id };
  }

  async passkeyRegistrationVerify(
    userId: string,
    challengeId: string,
    response: any,
    name: string
  ) {
    const row = await this._repo.consumeChallenge(challengeId, 'register');
    if (!row || row.userId !== userId) {
      throw new HttpException('The passkey request expired. Try again.', 400);
    }
    const { rpID, origin } = webauthnConfig();
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: row.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
    } catch (e: any) {
      throw new HttpException('Could not verify the passkey', 400);
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new HttpException('Could not verify the passkey', 400);
    }
    const info = verification.registrationInfo;
    const label = (name || '').trim().slice(0, 40) || 'Passkey';
    const created = await this._repo.createPasskey({
      userId,
      name: label,
      credentialId: info.credential.id,
      publicKey: info.credential.publicKey,
      counter: info.credential.counter,
      transports: (info.credential.transports as string[]) || [],
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
    });
    this._passkeyCount.delete(userId);
    return { id: created.id, name: created.name };
  }

  async removePasskey(userId: string, id: string) {
    const ok = await this._repo.deletePasskey(userId, id);
    this._passkeyCount.delete(userId);
    return { removed: ok };
  }

  // userId given = second factor for that user; omitted = password-less sign-in
  // (the browser shows its own credential picker)
  async passkeyAuthOptions(userId?: string) {
    const { rpID } = webauthnConfig();
    let allowCredentials: { id: string; transports?: any }[] | undefined;
    if (userId) {
      const list = await this._repo.listPasskeys(userId);
      allowCredentials = list.map((p) => ({
        id: p.credentialId,
        transports: p.transports as any,
      }));
    }
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials,
      userVerification: 'required',
    });
    const row = await this._repo.createChallenge({
      userId: userId || null,
      kind: 'authenticate',
      challenge: options.challenge,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    });
    return { options, challengeId: row.id };
  }

  // returns the id of the user the passkey belongs to, or throws
  async passkeyAuthVerify(
    challengeId: string,
    response: any,
    expectedUserId?: string
  ) {
    if (expectedUserId) {
      await this.assertNotLocked(expectedUserId);
    }
    const row = await this._repo.consumeChallenge(challengeId, 'authenticate');
    const fail = async (): Promise<never> => {
      if (expectedUserId) {
        await this.recordFailure(expectedUserId);
      }
      throw new HttpException('That passkey was not accepted', 400);
    };
    if (!row || (expectedUserId && row.userId !== expectedUserId)) {
      return fail();
    }
    const passkey = await this._repo.findPasskeyByCredentialId(response?.id);
    if (
      !passkey ||
      (expectedUserId && passkey.userId !== expectedUserId) ||
      (row.userId && passkey.userId !== row.userId)
    ) {
      return fail();
    }
    const { rpID, origin } = webauthnConfig();
    try {
      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: row.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(passkey.publicKey),
          counter: passkey.counter,
          transports: passkey.transports as any,
        },
      });
      if (!verification.verified) {
        return fail();
      }
      await this._repo.touchPasskey(
        passkey.id,
        verification.authenticationInfo.newCounter
      );
    } catch (e) {
      if (e instanceof HttpException) {
        throw e;
      }
      return fail();
    }
    return passkey.userId;
  }

  // ---- sessions ------------------------------------------------------------------------
  async createSession(data: {
    id: string;
    userId: string;
    userAgent?: string | null;
    ip?: string | null;
    country?: string | null;
    deviceId?: string | null;
  }) {
    await this._repo.createSession({ ...data, stepUpAt: new Date() });
    this.remember(data.id, { revoked: false, stepUpAt: new Date() });
  }

  private remember(
    key: string,
    state: { revoked: boolean; stepUpAt: Date | null },
    lastSeenWrittenAt = Date.now()
  ) {
    if (this._sessions.size >= MAX_CACHE) {
      this._sessions.clear();
    }
    this._sessions.set(key, {
      ...state,
      checkedAt: Date.now(),
      lastSeenWrittenAt,
    });
  }

  // Called by the auth middleware on every request. The answer is cached for
  // 30 seconds so this is not a database hit per request, and a session
  // revoked in this process is refused at once; in another process within 30s.
  // A token with no row yet (signed before this release) gets one here.
  async checkSession(
    userId: string,
    key: string,
    meta: { userAgent?: string | null; ip?: string | null; country?: string | null },
    now = Date.now()
  ): Promise<{ ok: boolean; stepUpAt: Date | null }> {
    const cached = this._sessions.get(key);
    if (cached && now - cached.checkedAt < SESSION_CACHE_MS) {
      return { ok: !cached.revoked, stepUpAt: cached.stepUpAt };
    }

    let row = await this._repo.getSession(key);
    if (!row) {
      row = await this._repo.createSession({
        id: key,
        userId,
        userAgent: meta.userAgent || null,
        ip: meta.ip || null,
        country: meta.country || null,
      });
    }
    if (row.userId !== userId || row.revokedAt) {
      this.remember(key, { revoked: true, stepUpAt: null });
      return { ok: false, stepUpAt: null };
    }

    let lastSeenWrittenAt = cached?.lastSeenWrittenAt ?? row.lastSeenAt.getTime();
    if (now - lastSeenWrittenAt > LAST_SEEN_WRITE_MS) {
      await this._repo.touchSession(key);
      lastSeenWrittenAt = now;
    }
    this.remember(key, { revoked: false, stepUpAt: row.stepUpAt }, lastSeenWrittenAt);
    return { ok: true, stepUpAt: row.stepUpAt };
  }

  async listSessions(userId: string, currentKey?: string) {
    const rows = await this._repo.listSessions(userId);
    return rows.map((s) => ({
      id: s.id,
      current: s.id === currentKey,
      device: describeUserAgent(s.userAgent),
      country: s.country,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
    }));
  }

  async revokeSession(userId: string, id: string) {
    const ok = await this._repo.revokeSession(userId, id);
    if (ok) {
      this.remember(id, { revoked: true, stepUpAt: null });
    }
    return { revoked: ok };
  }

  async revokeOtherSessions(userId: string, currentKey?: string) {
    const ids = await this._repo.revokeAllSessions(userId, currentKey);
    ids.forEach((id) => this.remember(id, { revoked: true, stepUpAt: null }));
    return { revoked: ids.length };
  }

  // sign out everywhere, this browser included (password reset, "wasn't me")
  async revokeAllSessions(userId: string) {
    const ids = await this._repo.revokeAllSessions(userId);
    ids.forEach((id) => this.remember(id, { revoked: true, stepUpAt: null }));
    await this._repo.bumpTokenVersion(userId);
    return { revoked: ids.length };
  }

  // ---- step-up ------------------------------------------------------------------------
  async markStepUp(key: string, now = Date.now()) {
    const at = new Date(now);
    await this._repo.markStepUp(key, at);
    const cached = this._sessions.get(key);
    if (cached) {
      cached.stepUpAt = at;
    }
  }

  async isStepUpFresh(key: string | undefined, now = Date.now()) {
    if (!key) {
      return false;
    }
    const cached = this._sessions.get(key);
    if (cached) {
      if (cached.revoked) {
        return false;
      }
      // a fresh answer is final; a stale one is re-read (another process may
      // have recorded a step-up since)
      if (isStepUpFresh(cached.stepUpAt, now)) {
        return true;
      }
    }
    const row = await this._repo.getSession(key);
    return !!row && !row.revokedAt && isStepUpFresh(row.stepUpAt, now);
  }

  // ---- devices ------------------------------------------------------------------------
  // New = this browser (device cookie) has no session for this user yet. A user
  // whose history has no device ids at all (accounts that predate the
  // feature) is never "new", so the deploy does not email everyone.
  async isNewDevice(userId: string, deviceId: string | undefined) {
    if (!(await this._repo.userHasAnyDeviceSession(userId))) {
      return false;
    }
    if (!deviceId) {
      return true;
    }
    return !(await this._repo.hasSeenDevice(userId, deviceId));
  }

  // ---- policy (org requirement, staff) -----------------------------------------------
  private async hasPasskey(userId: string, now = Date.now()) {
    const cached = this._passkeyCount.get(userId);
    if (cached && now - cached.at < PASSKEY_CACHE_MS) {
      return cached.n > 0;
    }
    const n = await this._repo.countPasskeys(userId);
    this._passkeyCount.set(userId, { n, at: now });
    return n > 0;
  }

  async policyFor(
    user: { id: string; isSuperAdmin?: boolean; twoFactorEnabledAt?: Date | null },
    org: { requireTwoFactorSince?: Date | null } | null | undefined,
    now = Date.now()
  ): Promise<TwoFactorPolicy> {
    const relevant = !!user.isSuperAdmin || !!org?.requireTwoFactorSince;
    const hasTwoFactor =
      !!user.twoFactorEnabledAt ||
      (relevant ? await this.hasPasskey(user.id, now) : false);
    return evaluateTwoFactorPolicy(
      {
        hasTwoFactor,
        isSuperAdmin: !!user.isSuperAdmin,
        orgRequireSince: org?.requireTwoFactorSince,
      },
      now
    );
  }

  // Extra fields for /user/self: whether the person has any second step
  // (authenticator app or passkey) and whether to show the soft nudge.
  // The channel count (one query) only runs for a young account that has not
  // already qualified by age.
  async nudgeFor(
    user: { id: string; twoFactorEnabledAt?: Date | null; createdAt?: Date | null },
    org: { id: string } | null | undefined,
    policy: { forceSetup: boolean },
    now = Date.now()
  ): Promise<{ enabled: boolean; nudge: boolean }> {
    const enabled =
      !!user.twoFactorEnabledAt || (await this.hasPasskey(user.id, now));
    if (enabled || policy.forceSetup) {
      return { enabled, nudge: false };
    }
    const old =
      !!user.createdAt &&
      now - new Date(user.createdAt).getTime() >=
        NUDGE_MIN_ACCOUNT_DAYS * 24 * 60 * 60 * 1000;
    const connectedChannels =
      old || !org?.id ? 0 : await this._repo.countConnectedChannels(org.id);
    return {
      enabled,
      nudge: shouldNudgeTwoFactor(
        {
          hasTwoFactor: enabled,
          forceSetup: policy.forceSetup,
          accountCreatedAt: user.createdAt ? new Date(user.createdAt) : null,
          connectedChannels,
        },
        now
      ),
    };
  }

  async setOrgRequirement(orgId: string, enabled: boolean) {
    const current = await this._repo.getOrgRequireTwoFactor(orgId);
    // turning it on twice must not restart the 7-day grace
    const since = enabled ? current?.requireTwoFactorSince || new Date() : null;
    await this._repo.setOrgRequireTwoFactor(orgId, since);
    return { requireTwoFactorSince: since };
  }
}
