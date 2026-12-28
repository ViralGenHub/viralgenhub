import { HttpException, Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import {
  HandoffPurpose,
  isValidChallenge,
  parseHandoffPurpose,
} from '@gitroom/helpers/utils/mobile.app';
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

  // base64url(sha256(verifier)), no padding (PKCE S256)
  static challengeFor(verifier: string) {
    return createHash('sha256').update(verifier).digest('base64url');
  }

  // 32 random bytes; only the sha256 is stored. "login" needs the app's PKCE
  // challenge; "connect" is a bearer link, so it carries no challenge.
  async createHandoff(
    userId: string,
    opts: {
      purpose: HandoffPurpose;
      challenge?: string;
      organizationId?: string | null;
    },
    now = new Date()
  ) {
    const purpose = parseHandoffPurpose(opts?.purpose);
    if (!purpose) {
      throw new HttpException('purpose must be login or connect', 400);
    }
    if (purpose === 'login' && !isValidChallenge(opts.challenge)) {
      throw new HttpException('a valid challenge is required', 400);
    }
    const code = randomBytes(32).toString('base64url');
    await this._repo.createHandoff({
      userId,
      codeHash: hashHandoffCode(code),
      expiresAt: new Date(now.getTime() + HANDOFF_TTL_MS),
      purpose,
      challenge: purpose === 'login' ? opts.challenge! : null,
      organizationId: opts.organizationId ?? null,
    });
    // housekeeping, never blocks the caller
    this._repo
      .purgeHandoffs(new Date(now.getTime() - 60 * 60 * 1000))
      .catch(() => {});
    return { code };
  }

  // a live (known, unused, unexpired) row for this code, or null
  private async liveRow(code: unknown, now: Date) {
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
    return row;
  }

  // Browser to app. The app proves it is the one that started the sign-in by
  // showing the verifier whose hash it sent as the challenge. A wrong or
  // missing verifier burns the code (fail closed). A connect code is refused
  // and left alone. Returns who and which workspace, or null.
  async redeemLogin(
    code: unknown,
    verifier: unknown,
    now = new Date()
  ): Promise<{ userId: string; organizationId: string | null } | null> {
    const row = await this.liveRow(code, now);
    if (!row || row.purpose !== 'login') {
      return null;
    }
    const ok =
      typeof verifier === 'string' &&
      verifier.length >= 43 &&
      verifier.length <= 128 &&
      !!row.challenge &&
      safeEqual(MobileService.challengeFor(verifier), row.challenge);
    // consume either way: a wrong verifier invalidates the code
    const consumed = await this._repo.consumeHandoff(row.id, now);
    if (!ok || !consumed) {
      return null;
    }
    return { userId: row.userId, organizationId: row.organizationId ?? null };
  }

  // The page behind the connect link asks who it is about to sign in as.
  // Does not consume the code.
  async peekConnect(code: unknown, now = new Date()) {
    const row = await this.liveRow(code, now);
    if (!row || row.purpose !== 'connect') {
      return null;
    }
    const user = await this._repo.getSignableUser(row.userId);
    if (!user) {
      return null;
    }
    const ws = await this._repo.memberWorkspace(row.userId, row.organizationId);
    return { email: maskEmail(user.email), workspace: ws.name };
  }

  // The tap on "Continue": consumes the connect code once.
  async continueConnect(
    code: unknown,
    now = new Date()
  ): Promise<{ userId: string; organizationId: string | null } | null> {
    const row = await this.liveRow(code, now);
    if (!row || row.purpose !== 'connect') {
      return null;
    }
    if (!(await this._repo.consumeHandoff(row.id, now))) {
      return null;
    }
    return { userId: row.userId, organizationId: row.organizationId ?? null };
  }

  // the workspace to put in the showorg cookie: only if the user is still a member
  async workspaceIfMember(userId: string, organizationId: string | null) {
    if (!organizationId) {
      return null;
    }
    const ws = await this._repo.memberWorkspace(userId, organizationId);
    return ws.isMember ? organizationId : null;
  }

  // sessions were revoked: no hand-off may outlive them
  async deleteHandoffsForUser(userId: string) {
    await this._repo.deleteHandoffsForUser(userId);
  }
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// j***@gmail.com
export const maskEmail = (email: string) => {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!domain) {
    return '***';
  }
  return `${local.slice(0, 1)}***@${domain}`;
};
