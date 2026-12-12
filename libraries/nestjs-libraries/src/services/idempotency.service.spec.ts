import 'reflect-metadata';
import { IdempotencyService } from './idempotency.service';

const fakeRedis = () => {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string) => m.get(k) ?? null,
    set: async (k: string, v: string, ...args: any[]) => {
      if (args.includes('NX') && m.has(k)) return null;
      m.set(k, v);
      return 'OK';
    },
    del: async (k: string) => (m.delete(k) ? 1 : 0),
  };
};

describe('IdempotencyService', () => {
  it('runs normally with no key', async () => {
    const svc = new IdempotencyService();
    svc.redis = fakeRedis() as any;
    const fn = jest.fn().mockResolvedValue([{ postId: 'a' }]);
    expect(await svc.run('o', undefined, fn)).toEqual({
      result: [{ postId: 'a' }],
      replayed: false,
    });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('replays the first result and creates nothing the second time', async () => {
    const svc = new IdempotencyService();
    svc.redis = fakeRedis() as any;
    const fn = jest.fn().mockResolvedValue([{ postId: 'a' }]);
    await svc.run('o', 'k1', fn);
    const again = await svc.run('o', 'k1', fn);
    expect(again).toEqual({ result: [{ postId: 'a' }], replayed: true });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('scopes keys per organisation', async () => {
    const svc = new IdempotencyService();
    svc.redis = fakeRedis() as any;
    const fn = jest.fn().mockResolvedValue(1);
    await svc.run('o1', 'k', fn);
    await svc.run('o2', 'k', fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('keeps a failed call retryable', async () => {
    const svc = new IdempotencyService();
    svc.redis = fakeRedis() as any;
    await expect(
      svc.run('o', 'k', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    const fn = jest.fn().mockResolvedValue('ok');
    expect((await svc.run('o', 'k', fn)).replayed).toBe(false);
  });

  it('answers 409 while a twin request is in flight', async () => {
    const svc = new IdempotencyService();
    const r = fakeRedis();
    svc.redis = r as any;
    let release: () => void = () => {};
    const slow = svc.run(
      'o',
      'k',
      () => new Promise((res) => (release = () => res('x')))
    );
    await new Promise((r2) => setImmediate(r2));
    await expect(svc.run('o', 'k', async () => 'y')).rejects.toThrow(
      /still being processed/
    );
    release();
    await slow;
  });

  it('rejects an over-long key', async () => {
    const svc = new IdempotencyService();
    svc.redis = fakeRedis() as any;
    await expect(
      svc.run('o', 'x'.repeat(201), async () => 1)
    ).rejects.toThrow();
  });
});
