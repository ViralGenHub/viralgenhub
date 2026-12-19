import 'reflect-metadata';
import { createHash } from 'crypto';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  HANDOFF_TTL_MS,
  hashHandoffCode,
  MAX_DEVICES_PER_USER,
  maskEmail,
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
    createHandoff: async (d: any) => {
      handoffs.push({ id: `h${handoffs.length + 1}`, usedAt: null, challenge: null, organizationId: null, ...d });
    },
    deleteHandoffsForUser: async (userId: string) => {
      for (let i = handoffs.length - 1; i >= 0; i--) {
        if (handoffs[i].userId === userId) handoffs.splice(i, 1);
      }
    },
    users: { u1: { id: 'u1', email: 'joseph@gmail.com' } } as Record<string, any>,
    members: { u1: [{ id: 'o1', name: 'Acme' }, { id: 'o2', name: 'Other' }] } as Record<string, any[]>,
    getSignableUser: async (userId: string) => repo.users[userId] || null,
    memberWorkspace: async (userId: string, orgId?: string | null) => {
      const rows = repo.members[userId] || [];
      const hit = orgId ? rows.find((r: any) => r.id === orgId) : undefined;
      return { isMember: !!hit, id: (hit || rows[0])?.id ?? null, name: (hit || rows[0])?.name ?? '' };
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

const verifierOf = (n = 1) => `verifier-${n}-`.padEnd(50, 'x');
const challengeOf = (v: string) => createHash('sha256').update(v).digest('base64url');

describe('MobileService handoff: login', () => {
  const login = async (svc: MobileService, v = verifierOf(), now = new Date(), org: string | null = 'o1') =>
    (await svc.createHandoff('u1', { purpose: 'login', challenge: challengeOf(v), organizationId: org }, now)).code;

  it('creates a 32-byte code, stores only its hash, the challenge and the workspace, valid 60 s', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const now = new Date('2026-12-19T10:00:00Z');
    const code = await login(svc, verifierOf(), now);
    expect(Buffer.from(code, 'base64url')).toHaveLength(32);
    expect(repo.handoffs[0].codeHash).toBe(hashHandoffCode(code));
    expect(JSON.stringify(repo.handoffs)).not.toContain(code);
    expect(repo.handoffs[0].purpose).toBe('login');
    expect(repo.handoffs[0].challenge).toBe(challengeOf(verifierOf()));
    expect(repo.handoffs[0].organizationId).toBe('o1');
    expect(repo.handoffs[0].expiresAt.getTime() - now.getTime()).toBe(HANDOFF_TTL_MS);
  });

  it('requires a purpose, and a well-formed challenge for login', async () => {
    const svc = new MobileService(makeRepo());
    await expect(svc.createHandoff('u1', {} as any)).rejects.toThrow();
    await expect(svc.createHandoff('u1', { purpose: 'other' } as any)).rejects.toThrow();
    await expect(svc.createHandoff('u1', { purpose: 'login' })).rejects.toThrow();
    await expect(svc.createHandoff('u1', { purpose: 'login', challenge: 'short' })).rejects.toThrow();
    await expect(svc.createHandoff('u1', { purpose: 'login', challenge: '+'.repeat(43) })).rejects.toThrow();
  });

  it('redeems once with the right verifier, returning the user and workspace', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const now = new Date();
    const code = await login(svc, verifierOf(), now);
    expect(await svc.redeemLogin(code, verifierOf(), now)).toEqual({ userId: 'u1', organizationId: 'o1' });
    expect(await svc.redeemLogin(code, verifierOf(), now)).toBeNull();
  });

  it('a wrong or missing verifier is refused and the code is burned', async () => {
    for (const bad of [verifierOf(2), undefined, '', 'short', ['x'] as any]) {
      const repo = makeRepo();
      const svc = new MobileService(repo);
      const now = new Date();
      const code = await login(svc, verifierOf(), now);
      expect(await svc.redeemLogin(code, bad, now)).toBeNull();
      // even the right verifier now fails: the code was invalidated
      expect(await svc.redeemLogin(code, verifierOf(), now)).toBeNull();
    }
  });

  it('refuses an expired code', async () => {
    const svc = new MobileService(makeRepo());
    const now = new Date('2026-12-19T10:00:00Z');
    const code = await login(svc, verifierOf(), now);
    const later = new Date(now.getTime() + HANDOFF_TTL_MS + 1);
    expect(await svc.redeemLogin(code, verifierOf(), later)).toBeNull();
  });

  it('refuses unknown, malformed and non-string codes', async () => {
    const svc = new MobileService(makeRepo());
    await login(svc);
    expect(await svc.redeemLogin('A'.repeat(43), verifierOf())).toBeNull();
    expect(await svc.redeemLogin('short', verifierOf())).toBeNull();
    expect(await svc.redeemLogin(undefined, verifierOf())).toBeNull();
    expect(await svc.redeemLogin(['x'] as any, verifierOf())).toBeNull();
  });

  it('a connect code is refused at login redeem and is not burned by it', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const { code } = await svc.createHandoff('u1', { purpose: 'connect', organizationId: 'o1' });
    expect(await svc.redeemLogin(code, verifierOf())).toBeNull();
    expect(repo.handoffs[0].usedAt).toBeNull();
    expect(await svc.continueConnect(code)).toEqual({ userId: 'u1', organizationId: 'o1' });
  });
});

describe('MobileService handoff: connect', () => {
  it('has no challenge', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    await svc.createHandoff('u1', { purpose: 'connect', challenge: challengeOf('x'), organizationId: 'o2' });
    expect(repo.handoffs[0].purpose).toBe('connect');
    expect(repo.handoffs[0].challenge).toBeNull();
  });

  it('peek shows a masked email and the workspace name and does not consume', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const { code } = await svc.createHandoff('u1', { purpose: 'connect', organizationId: 'o2' });
    expect(await svc.peekConnect(code)).toEqual({ email: 'j***@gmail.com', workspace: 'Other' });
    expect(await svc.peekConnect(code)).toEqual({ email: 'j***@gmail.com', workspace: 'Other' });
    expect(repo.handoffs[0].usedAt).toBeNull();
    expect(await svc.continueConnect(code)).not.toBeNull();
  });

  it('peek falls back to the first workspace when the stored one is gone', async () => {
    const svc = new MobileService(makeRepo());
    const { code } = await svc.createHandoff('u1', { purpose: 'connect', organizationId: 'gone' });
    expect((await svc.peekConnect(code))!.workspace).toBe('Acme');
  });

  it('peek refuses used, expired, login-purpose, unknown and disabled-user codes', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    const now = new Date('2026-12-19T10:00:00Z');
    const { code } = await svc.createHandoff('u1', { purpose: 'connect' }, now);
    expect(await svc.peekConnect(code, new Date(now.getTime() + HANDOFF_TTL_MS + 1))).toBeNull();
    expect(await svc.peekConnect('A'.repeat(43), now)).toBeNull();
    const l = await svc.createHandoff('u1', { purpose: 'login', challenge: challengeOf('v') }, now);
    expect(await svc.peekConnect(l.code, now)).toBeNull();
    await svc.continueConnect(code, now);
    expect(await svc.peekConnect(code, now)).toBeNull();
    const c2 = await svc.createHandoff('u1', { purpose: 'connect' }, now);
    delete repo.users.u1;
    expect(await svc.peekConnect(c2.code, now)).toBeNull();
  });

  it('continue consumes the code exactly once', async () => {
    const svc = new MobileService(makeRepo());
    const { code } = await svc.createHandoff('u1', { purpose: 'connect', organizationId: 'o1' });
    expect(await svc.continueConnect(code)).toEqual({ userId: 'u1', organizationId: 'o1' });
    expect(await svc.continueConnect(code)).toBeNull();
  });

  it('continue refuses a login code', async () => {
    const svc = new MobileService(makeRepo());
    const { code } = await svc.createHandoff('u1', { purpose: 'login', challenge: challengeOf('v') });
    expect(await svc.continueConnect(code)).toBeNull();
  });
});

describe('MobileService workspace and revoke', () => {
  it('returns the workspace only for a current member', async () => {
    const svc = new MobileService(makeRepo());
    expect(await svc.workspaceIfMember('u1', 'o1')).toBe('o1');
    expect(await svc.workspaceIfMember('u1', 'someone-elses')).toBeNull();
    expect(await svc.workspaceIfMember('u1', null)).toBeNull();
    expect(await svc.workspaceIfMember('u2', 'o1')).toBeNull();
  });

  it('deleteHandoffsForUser removes that user\'s codes only', async () => {
    const repo = makeRepo();
    const svc = new MobileService(repo);
    await svc.createHandoff('u1', { purpose: 'connect' });
    await svc.createHandoff('u2', { purpose: 'connect' });
    await svc.deleteHandoffsForUser('u1');
    expect(repo.handoffs.map((h: any) => h.userId)).toEqual(['u2']);
  });
});

describe('maskEmail', () => {
  it('keeps the first letter and the domain', () => {
    expect(maskEmail('joseph@gmail.com')).toBe('j***@gmail.com');
    expect(maskEmail('a@b.co')).toBe('a***@b.co');
    expect(maskEmail('nonsense')).toBe('***');
  });
});
