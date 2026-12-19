import { createHash, randomBytes } from 'node:crypto';
import { createActionQueue, createDedupe } from '../src/lib/actionQueue';
import { createLoginTracker } from '../src/lib/loginSession';
import { base64url, createPkcePair, type PkceDeps } from '../src/lib/pkce';

const nodeDeps: PkceDeps = {
  randomBytes: (n) => new Uint8Array(randomBytes(n)),
  sha256Base64: async (input) => createHash('sha256').update(input).digest('base64'),
};

describe('verifier and challenge', () => {
  it('has the right shape: 43 base64url chars each, challenge = base64url(sha256(verifier))', async () => {
    const { verifier, challenge } = await createPkcePair(nodeDeps);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });
  it('uses 32 random bytes and is different every time', async () => {
    const sizes: number[] = [];
    const deps: PkceDeps = { ...nodeDeps, randomBytes: (n) => (sizes.push(n), nodeDeps.randomBytes(n)) };
    const a = await createPkcePair(deps);
    const b = await createPkcePair(deps);
    expect(sizes).toEqual([32, 32]);
    expect(a.verifier).not.toBe(b.verifier);
  });
  it('encodes base64url like node, without padding', () => {
    for (const len of [1, 2, 3, 31, 32, 33]) {
      const bytes = new Uint8Array(randomBytes(len));
      expect(base64url(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
    }
    expect(base64url(new Uint8Array([251, 255, 254]))).toBe('-__-');
  });
});

describe('login tracker', () => {
  const GOOD = 'viralgenhub://auth?code=abcDEF123456';
  it('accepts the code from the pending session once, with its verifier', () => {
    const t = createLoginTracker();
    const id = t.begin('verifier-1');
    expect(t.complete(id, GOOD)).toEqual({ code: 'abcDEF123456', verifier: 'verifier-1' });
    expect(t.complete(id, GOOD)).toBeNull(); // single use
  });
  it('rejects a result for a session that was replaced', () => {
    const t = createLoginTracker();
    const first = t.begin('old');
    const second = t.begin('new');
    expect(t.complete(first, GOOD)).toBeNull();
    expect(t.complete(second, GOOD)).toEqual({ code: 'abcDEF123456', verifier: 'new' });
  });
  it('rejects a code when nothing is pending, or for an unknown session', () => {
    const t = createLoginTracker();
    expect(t.complete(1, GOOD)).toBeNull();
    const id = t.begin('v');
    expect(t.complete(id + 1, GOOD)).toBeNull();
    expect(t.isPending(id)).toBe(true);
  });
  it('rejects results without a valid auth code and clears the session', () => {
    const t = createLoginTracker();
    const id = t.begin('v');
    expect(t.complete(id, 'viralgenhub://return?code=abcDEF123456')).toBeNull();
    expect(t.isPending(id)).toBe(false);
  });
  it('cancel clears only the pending session', () => {
    const t = createLoginTracker();
    const first = t.begin('a');
    const second = t.begin('b');
    t.cancel(first);
    expect(t.isPending(second)).toBe(true);
    t.cancel(second);
    expect(t.isPending(second)).toBe(false);
  });
});

describe('action queue while locked', () => {
  it('runs at once when unlocked', () => {
    const q = createActionQueue();
    const fn = jest.fn();
    q.dispatch(fn, false);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('holds actions while locked and runs them in order after unlock, once', () => {
    const q = createActionQueue();
    const calls: string[] = [];
    q.dispatch(() => calls.push('push-tap'), true);
    q.dispatch(() => calls.push('return-link'), true);
    expect(calls).toEqual([]);
    expect(q.size()).toBe(2);
    q.drain();
    expect(calls).toEqual(['push-tap', 'return-link']);
    q.drain();
    expect(calls).toEqual(['push-tap', 'return-link']);
  });
  it('keeps at most the 10 most recent actions', () => {
    const q = createActionQueue();
    for (let i = 0; i < 15; i += 1) q.dispatch(() => undefined, true);
    expect(q.size()).toBe(10);
  });
});

describe('return link dedupe', () => {
  it('lets the first through and drops the repeat inside the window', () => {
    const first = createDedupe(5000);
    expect(first('viralgenhub://return?path=%2Fa', 1000)).toBe(true);
    expect(first('viralgenhub://return?path=%2Fa', 1500)).toBe(false);
    expect(first('viralgenhub://return?path=%2Fb', 1500)).toBe(true);
    expect(first('viralgenhub://return?path=%2Fa', 7000)).toBe(true);
  });
});
