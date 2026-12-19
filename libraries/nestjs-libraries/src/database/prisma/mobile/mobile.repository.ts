import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class MobileRepository {
  constructor(
    private _device: PrismaRepository<'userDevice'>,
    private _handoff: PrismaRepository<'mobileHandoff'>,
    private _userOrg: PrismaRepository<'userOrganization'>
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
      // a token that moves to another account is tied to the new one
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

  createHandoff(userId: string, codeHash: string, expiresAt: Date) {
    return this._handoff.model.mobileHandoff.create({
      data: { userId, codeHash, expiresAt },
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

  purgeHandoffs(olderThan: Date) {
    return this._handoff.model.mobileHandoff.deleteMany({
      where: { expiresAt: { lt: olderThan } },
    });
  }
}
