import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { MobileRepository } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.repository';

export const MAX_DEVICES_PER_USER = 10;
export const HANDOFF_TTL_MS = 60_000;
const CODE_SHAPE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, base64url

export const hashHandoffCode = (code: string) =>
  createHash('sha256').update(code).digest('hex');

@Injectable()
export class MobileService {
  constructor(private _repo: MobileRepository) {}

  async registerDevice(
    userId: string,
    d: {
      token: string;
      platform: string;
      deviceName?: string;
      appVersion?: string;
    }
  ) {
    await this._repo.upsertDevice(userId, d);
    // keep the newest MAX_DEVICES_PER_USER, drop the least recently seen
    const all = await this._repo.listDevices(userId);
    if (all.length > MAX_DEVICES_PER_USER) {
      const drop = all
        .slice(0, all.length - MAX_DEVICES_PER_USER)
        .filter((x) => x.token !== d.token)
        .map((x) => x.id);
      if (drop.length) {
        await this._repo.deleteDevicesById(drop);
      }
    }
    return { ok: true };
  }

  async removeDevice(userId: string, token: string) {
    await this._repo.removeDevice(userId, token);
    return { ok: true };
  }

  // 32 random bytes; only the sha256 is stored
  async createHandoff(userId: string, now = new Date()) {
    const code = randomBytes(32).toString('base64url');
    await this._repo.createHandoff(
      userId,
      hashHandoffCode(code),
      new Date(now.getTime() + HANDOFF_TTL_MS)
    );
    // housekeeping, never blocks the caller
    this._repo
      .purgeHandoffs(new Date(now.getTime() - 60 * 60 * 1000))
      .catch(() => {});
    return { code };
  }

  // the user id the code was minted for, or null (unknown, expired or used)
  async redeemHandoff(code: unknown, now = new Date()): Promise<string | null> {
    if (typeof code !== 'string' || !CODE_SHAPE.test(code)) {
      return null;
    }
    const hash = hashHandoffCode(code);
    const row = await this._repo.findHandoff(hash);
    if (!row) {
      return null;
    }
    const a = Buffer.from(row.codeHash, 'hex');
    const b = Buffer.from(hash, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return null;
    }
    if (row.usedAt || row.expiresAt.getTime() <= now.getTime()) {
      return null;
    }
    return (await this._repo.consumeHandoff(row.id, now)) ? row.userId : null;
  }
}
