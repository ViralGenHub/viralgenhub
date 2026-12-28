import { Injectable } from '@nestjs/common';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class MobileRepository {
  constructor(
    private _device: PrismaRepository<'userDevice'>,
    private _handoff: PrismaRepository<'mobileHandoff'>,
    private _userOrg: PrismaRepository<'userOrganization'>,
    private _user: PrismaRepository<'user'>,
    private _transaction: PrismaTransaction
  ) {}

  upsertDevice(
    userId: string,
    d: {
      token: string;
      platform: string;
      deviceName?: string;
      appVersion?: string;
    }
  ) {
    const now = new Date();
    // a token that moves to another account leaves the old account in the same
    // transaction (a phone can change account; the old one must stop getting pushes)
    return this._transaction.model.$transaction([
      this._device.model.userDevice.deleteMany({
        where: { token: d.token, userId: { not: userId } },
      }),
      this.upsertOne(userId, d, now),
    ]);
  }

  private upsertOne(
    userId: string,
    d: {
      token: string;
      platform: string;
      deviceName?: string;
      appVersion?: string;
    },
    now: Date
  ) {
    return this._device.model.userDevice.upsert({
      where: { token: d.token },
      create: {
        userId,
        token: d.token,
        platform: d.platform,
        deviceName: d.deviceName ?? null,
        appVersion: d.appVersion ?? null,
        lastSeenAt: now,
      },
      update: {
        userId,
        platform: d.platform,
        deviceName: d.deviceName ?? null,
        appVersion: d.appVersion ?? null,
        lastSeenAt: now,
      },
    });
  }

  listDevices(userId: string) {
    return this._device.model.userDevice.findMany({
      where: { userId },
      orderBy: { lastSeenAt: 'asc' },
      select: { id: true, token: true },
    });
  }

  deleteDevicesById(ids: string[]) {
    return this._device.model.userDevice.deleteMany({
      where: { id: { in: ids } },
    });
  }

  // only the caller's own token can be removed
  removeDevice(userId: string, token: string) {
    return this._device.model.userDevice.deleteMany({
      where: { userId, token },
    });
  }

  deleteTokens(tokens: string[]) {
    return this._device.model.userDevice.deleteMany({
      where: { token: { in: tokens } },
    });
  }

  // devices of the active, non-disabled members of a workspace
  async devicesForOrganization(organizationId: string) {
    const members = await this._userOrg.model.userOrganization.findMany({
      where: { organizationId, disabled: false },
      select: { userId: true },
    });
    if (!members.length) {
      return [];
    }
    return this._device.model.userDevice.findMany({
      where: {
        userId: { in: members.map((m) => m.userId) },
        user: { disabled: false, deletedAt: null },
      },
      select: { token: true, userId: true },
    });
  }

  createHandoff(data: {
    userId: string;
    codeHash: string;
    expiresAt: Date;
    purpose: string;
    challenge?: string | null;
    organizationId?: string | null;
  }) {
    return this._handoff.model.mobileHandoff.create({
      data: {
        userId: data.userId,
        codeHash: data.codeHash,
        expiresAt: data.expiresAt,
        purpose: data.purpose,
        challenge: data.challenge ?? null,
        organizationId: data.organizationId ?? null,
      },
    });
  }

  findHandoff(codeHash: string) {
    return this._handoff.model.mobileHandoff.findUnique({ where: { codeHash } });
  }

  // atomic single use: only one caller can flip usedAt from null
  async consumeHandoff(id: string, now: Date) {
    const res = await this._handoff.model.mobileHandoff.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    return res.count === 1;
  }

  // every hand-off of a user (sessions were revoked)
  deleteHandoffsForUser(userId: string) {
    return this._handoff.model.mobileHandoff.deleteMany({ where: { userId } });
  }

  // the user, only if the account can still sign in
  getSignableUser(userId: string) {
    return this._user.model.user.findFirst({
      where: { id: userId, activated: true, disabled: false, deletedAt: null },
      select: { id: true, email: true },
    });
  }

  // the stored workspace if the user is still an active member, else their first
  async memberWorkspace(userId: string, organizationId?: string | null) {
    const rows = await this._userOrg.model.userOrganization.findMany({
      where: { userId, disabled: false },
      select: { organizationId: true, organization: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const hit = organizationId
      ? rows.find((r) => r.organizationId === organizationId)
      : undefined;
    return {
      isMember: !!hit,
      id: (hit || rows[0])?.organizationId ?? null,
      name: (hit || rows[0])?.organization?.name ?? '',
    };
  }

  purgeHandoffs(olderThan: Date) {
    return this._handoff.model.mobileHandoff.deleteMany({
      where: { expiresAt: { lt: olderThan } },
    });
  }
}
