import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  HANDOFF_TTL_MS,
  hashHandoffCode,
  MAX_DEVICES_PER_USER,
  MobileService,
} from './mobile.service';
import { UserDeviceDto } from '@gitroom/nestjs-libraries/dtos/users/user.device.dto';

// In-memory stand-in for MobileRepository with the same semantics as the queries.
const makeRepo = () => {
  const devices: any[] = [];
  const handoffs: any[] = [];
  let clock = 0;
  const repo: any = {
    devices,
    handoffs,
    upsertDevice: async (userId: string, d: any) => {
      const found = devices.find((x) => x.token === d.token);
      clock += 1;
      if (found) {
        Object.assign(found, d, { userId, lastSeenAt: clock });
        return found;
      }
      const row = { id: `d${devices.length + 1}-${clock}`, userId, ...d, lastSeenAt: clock };
      devices.push(row);
      return row;
    },
    listDevices: async (userId: string) =>
      devices
        .filter((x) => x.userId === userId)
        .sort((a, b) => a.lastSeenAt - b.lastSeenAt)
        .map((x) => ({ id: x.id, token: x.token })),
    deleteDevicesById: async (ids: string[]) => {
      for (const id of ids) {
        const i = devices.findIndex((x) => x.id === id);
        if (i >= 0) devices.splice(i, 1);
      }
    },
    removeDevice: async (userId: string, token: string) => {
      const i = devices.findIndex((x) => x.userId === userId && x.token === token);
      if (i >= 0) devices.splice(i, 1);
    },
    createHandoff: async (userId: string, codeHash: string, expiresAt: Date) => {
      handoffs.push({ id: `h${handoffs.length + 1}`, userId, codeHash, expiresAt, usedAt: null });
    },
    findHandoff: async (codeHash: string) =>
      handoffs.find((h) => h.codeHash === codeHash) || null,
    consumeHandoff: async (id: string, now: Date) => {
      const h = handoffs.find((x) => x.id === id);
      if (!h || h.usedAt || h.expiresAt <= now) return false;
      h.usedAt = now;
      return true;
    },
    purgeHandoffs: async () => ({}),
  };
  return repo;
};

const tok = (n: number) => `ExponentPushToken[abcdefgh${n}]`;

describe('UserDeviceDto', () => {
  const check = async (o: any) =>
    (await validate(plainToInstance(UserDeviceDto, o))).length;

  it('accepts an Expo push token', async () => {
    expect(await check({ token: tok(1), platform: 'ios' })).toBe(0);
    expect(
      await check({ token: 'ExpoPushToken[abcdefgh12]', platform: 'android', deviceName: 'Pixel', appVersion: '1.0.0' })
    ).toBe(0);
  });

  it('rejects other tokens, bad platforms and oversize fields', async () => {
    expect(await check({ token: 'abc', platform: 'ios' })).toBeGreaterThan(0);
    expect(await check({ token: 'ExponentPushToken[]', platform: 'ios' })).toBeGreaterThan(0);
    expect(await check({ token: tok(1), platform: 'windows' })).toBeGreaterThan(0);
    expect(await check({ token: tok(1), platform: 'ios', deviceName: 'x'.repeat(101) })).toBeGreaterThan(0);
  });
});

describe('MobileService devices', () => {
  it('upserts by token and ties it to the latest user', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    await svc.registerDevice('u1', { token: tok(1), platform: 'ios' });
    await svc.registerDevice('u2', { token: tok(1), platform: 'ios' });
    expect(repo.devices).toHaveLength(1);
    expect(repo.devices[0].userId).toBe('u2');
  });

  it('caps at 10 devices per user and drops the oldest', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    for (let i = 1; i <= MAX_DEVICES_PER_USER + 2; i++) {
      await svc.registerDevice('u1', { token: tok(i), platform: 'android' });
    }
    const mine = repo.devices.filter((d: any) => d.userId === 'u1');
    expect(mine).toHaveLength(MAX_DEVICES_PER_USER);
    expect(mine.map((d: any) => d.token)).not.toContain(tok(1));
    expect(mine.map((d: any) => d.token)).not.toContain(tok(2));
    expect(mine.map((d: any) => d.token)).toContain(tok(12));
  });

  it('removes only the caller\'s own token', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    await svc.registerDevice('u1', { token: tok(1), platform: 'ios' });
    await svc.removeDevice('u2', tok(1));
    expect(repo.devices).toHaveLength(1);
    expect(await svc.removeDevice('u1', tok(1))).toEqual({ ok: true });
    expect(repo.devices).toHaveLength(0);
  });
});

describe('MobileService handoff', () => {
  it('creates a 32-byte code, stores only its hash, valid 60 s', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const now = new Date('2026-12-19T10:00:00Z');
    const { code } = await svc.createHandoff('u1', now);
    expect(Buffer.from(code, 'base64url')).toHaveLength(32);
    expect(repo.handoffs[0].codeHash).toBe(hashHandoffCode(code));
    expect(JSON.stringify(repo.handoffs)).not.toContain(code);
    expect(repo.handoffs[0].expiresAt.getTime() - now.getTime()).toBe(HANDOFF_TTL_MS);
  });

  it('redeems once, for the right user', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const now = new Date();
    const { code } = await svc.createHandoff('u1', now);
    expect(await svc.redeemHandoff(code, now)).toBe('u1');
  });

  it('refuses a reused code', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const now = new Date();
    const { code } = await svc.createHandoff('u1', now);
    expect(await svc.redeemHandoff(code, now)).toBe('u1');
    expect(await svc.redeemHandoff(code, now)).toBeNull();
  });

  it('refuses an expired code', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const now = new Date('2026-12-19T10:00:00Z');
    const { code } = await svc.createHandoff('u1', now);
    const later = new Date(now.getTime() + HANDOFF_TTL_MS + 1);
    expect(await svc.redeemHandoff(code, later)).toBeNull();
  });

  it('refuses unknown, malformed and non-string codes', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    await svc.createHandoff('u1');
    expect(await svc.redeemHandoff('A'.repeat(43))).toBeNull();
    expect(await svc.redeemHandoff('short')).toBeNull();
    expect(await svc.redeemHandoff(undefined)).toBeNull();
    expect(await svc.redeemHandoff(['x'] as any)).toBeNull();
  });
});
