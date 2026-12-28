import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// Security phase B5a: every database read and write of two-factor, passkeys,
// sessions and the workspace requirement. No rules here (see two.factor.ts and
// security.service.ts), only queries, so the service can be tested with a fake.
@Injectable()
export class SecurityRepository {
  constructor(
    private _user: PrismaRepository<'user'>,
    private _session: PrismaRepository<'userSession'>,
    private _passkey: PrismaRepository<'userPasskey'>,
    private _challenge: PrismaRepository<'webAuthnChallenge'>,
    private _org: PrismaRepository<'organization'>,
    private _raw: PrismaRepository<'$executeRaw'>,
    private _integration: PrismaRepository<'integration'>,
    private _handoff: PrismaRepository<'mobileHandoff'>
  ) {}

  // ---- user: two-factor state ----------------------------------------------
  getUserSecurity(userId: string) {
    return this._user.model.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        password: true,
        providerName: true,
        isSuperAdmin: true,
        tokenVersion: true,
        twoFactorSecret: true,
        twoFactorPendingSecret: true,
        twoFactorEnabledAt: true,
        twoFactorRecoveryCodes: true,
        twoFactorLastStep: true,
        twoFactorFailedAttempts: true,
        twoFactorLockedUntil: true,
      },
    });
  }

  savePendingSecret(userId: string, encryptedSecret: string) {
    return this._user.model.user.update({
      where: { id: userId },
      data: { twoFactorPendingSecret: encryptedSecret },
    });
  }

  enableTotp(
    userId: string,
    encryptedSecret: string,
    recoveryHashes: string[],
    step: number
  ) {
    return this._user.model.user.update({
      where: { id: userId },
      data: {
        twoFactorSecret: encryptedSecret,
        twoFactorPendingSecret: null,
        twoFactorEnabledAt: new Date(),
        twoFactorRecoveryCodes: recoveryHashes,
        twoFactorLastStep: step,
        twoFactorFailedAttempts: 0,
        twoFactorLockedUntil: null,
      },
    });
  }

  disableTotp(userId: string) {
    return this._user.model.user.update({
      where: { id: userId },
      data: {
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
        twoFactorEnabledAt: null,
        twoFactorRecoveryCodes: [],
        twoFactorLastStep: null,
        twoFactorFailedAttempts: 0,
        twoFactorLockedUntil: null,
      },
    });
  }

  replaceRecoveryCodes(userId: string, hashes: string[]) {
    return this._user.model.user.update({
      where: { id: userId },
      data: { twoFactorRecoveryCodes: hashes },
    });
  }

  // Atomic single use: the row is only changed if the hash is still in the
  // array, and the affected-row count says whether this call won the race.
  async spendRecoveryCode(userId: string, hash: string) {
    const rows = await this._raw.model.$executeRaw(
      Prisma.sql`UPDATE "User" SET "twoFactorRecoveryCodes" = array_remove("twoFactorRecoveryCodes", ${hash}) WHERE "id" = ${userId} AND ${hash} = ANY("twoFactorRecoveryCodes")`
    );
    return rows === 1;
  }

  // Atomic replay guard: only moves the step forward.
  async acceptTotpStep(userId: string, step: number) {
    const res = await this._user.model.user.updateMany({
      where: {
        id: userId,
        OR: [
          { twoFactorLastStep: null },
          { twoFactorLastStep: { lt: step } },
        ],
      },
      data: { twoFactorLastStep: step },
    });
    return res.count === 1;
  }

  setLockState(
    userId: string,
    state: { failedAttempts: number; lockedUntil: Date | null }
  ) {
    return this._user.model.user.update({
      where: { id: userId },
      data: {
        twoFactorFailedAttempts: state.failedAttempts,
        twoFactorLockedUntil: state.lockedUntil,
      },
    });
  }

  bumpTokenVersion(userId: string) {
    return this._user.model.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
  }

  // ---- passkeys --------------------------------------------------------------
  listPasskeys(userId: string) {
    return this._passkey.model.userPasskey.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
  }

  // Channels that are actually connected: not deleted, not disabled, not
  // waiting for a re-connect or half-way through connecting.
  countConnectedChannels(organizationId: string) {
    return this._integration.model.integration.count({
      where: {
        organizationId,
        deletedAt: null,
        disabled: false,
        refreshNeeded: false,
        inBetweenSteps: false,
      },
    });
  }

  countPasskeys(userId: string) {
    return this._passkey.model.userPasskey.count({ where: { userId } });
  }

  createPasskey(data: {
    userId: string;
    name: string;
    credentialId: string;
    publicKey: Uint8Array;
    counter: number;
    transports: string[];
    deviceType?: string;
    backedUp?: boolean;
  }) {
    return this._passkey.model.userPasskey.create({
      data: { ...data, publicKey: Buffer.from(data.publicKey) },
    });
  }

  findPasskeyByCredentialId(credentialId: string) {
    return this._passkey.model.userPasskey.findUnique({
      where: { credentialId },
    });
  }

  touchPasskey(id: string, counter: number) {
    return this._passkey.model.userPasskey.update({
      where: { id },
      data: { counter, lastUsedAt: new Date() },
    });
  }

  async deletePasskey(userId: string, id: string) {
    const res = await this._passkey.model.userPasskey.deleteMany({
      where: { id, userId },
    });
    return res.count === 1;
  }

  // ---- webauthn challenges -----------------------------------------------------
  createChallenge(data: {
    userId: string | null;
    kind: string;
    challenge: string;
    expiresAt: Date;
  }) {
    return this._challenge.model.webAuthnChallenge.create({ data });
  }

  // Read-and-delete: the delete count decides who consumed it, so a challenge
  // can be spent once only.
  async consumeChallenge(id: string, kind: string) {
    const row = await this._challenge.model.webAuthnChallenge.findUnique({
      where: { id },
    });
    if (!row || row.kind !== kind) {
      return null;
    }
    const gone = await this._challenge.model.webAuthnChallenge.deleteMany({
      where: { id },
    });
    if (gone.count !== 1 || row.expiresAt.getTime() < Date.now()) {
      return null;
    }
    return row;
  }

  purgeExpiredChallenges() {
    return this._challenge.model.webAuthnChallenge.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
  }

  // ---- sessions ------------------------------------------------------------
  createSession(data: {
    id: string;
    userId: string;
    userAgent?: string | null;
    ip?: string | null;
    country?: string | null;
    deviceId?: string | null;
    stepUpAt?: Date | null;
  }) {
    return this._session.model.userSession.create({ data });
  }

  getSession(id: string) {
    return this._session.model.userSession.findUnique({ where: { id } });
  }

  touchSession(id: string) {
    return this._session.model.userSession.updateMany({
      where: { id },
      data: { lastSeenAt: new Date() },
    });
  }

  listSessions(userId: string) {
    return this._session.model.userSession.findMany({
      where: { userId, revokedAt: null },
      orderBy: { lastSeenAt: 'desc' },
      take: 50,
    });
  }

  markStepUp(id: string, at: Date) {
    return this._session.model.userSession.updateMany({
      where: { id },
      data: { stepUpAt: at },
    });
  }

  async revokeSession(userId: string, id: string) {
    const res = await this._session.model.userSession.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return res.count === 1;
  }

  async revokeAllSessions(userId: string, exceptId?: string) {
    const rows = await this._session.model.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    await this._session.model.userSession.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { revokedAt: new Date() },
    });
    // a native app hand-off code is a way to start a session: none may outlive
    // a revoke
    await this._handoff.model.mobileHandoff.deleteMany({ where: { userId } });
    return rows.map((r) => r.id);
  }

  async hasSeenDevice(userId: string, deviceId: string) {
    const count = await this._session.model.userSession.count({
      where: { userId, deviceId },
    });
    return count > 0;
  }

  async userHasAnyDeviceSession(userId: string) {
    const count = await this._session.model.userSession.count({
      where: { userId, deviceId: { not: null } },
    });
    return count > 0;
  }

  // ---- workspace requirement ----------------------------------------------------
  setOrgRequireTwoFactor(orgId: string, since: Date | null) {
    return this._org.model.organization.update({
      where: { id: orgId },
      data: { requireTwoFactorSince: since },
    });
  }

  getOrgRequireTwoFactor(orgId: string) {
    return this._org.model.organization.findUnique({
      where: { id: orgId },
      select: { id: true, requireTwoFactorSince: true },
    });
  }
}
