import 'reflect-metadata';
import {
  classifyNotification,
  MobilePushService,
  PushMessage,
} from './mobile.push.service';

const makeRepo = (tokens: string[]) => {
  const deleted: string[][] = [];
  return {
    deleted,
    devicesForOrganization: jest.fn(async () =>
      tokens.map((token) => ({ token, userId: 'u1' }))
    ),
    deleteTokens: jest.fn(async (t: string[]) => {
      deleted.push(t);
    }),
  } as any;
};

const tokens = (n: number) =>
  Array.from({ length: n }, (_, i) => `ExponentPushToken[token${i}xxxx]`);

describe('MobilePushService', () => {
  const OLD = process.env.MOBILE_PUSH_ENABLED;
  afterEach(() => {
    process.env.MOBILE_PUSH_ENABLED = OLD;
  });

  it('is a no-op unless MOBILE_PUSH_ENABLED=true', async () => {
    delete process.env.MOBILE_PUSH_ENABLED;
    const repo = makeRepo(tokens(3));
    const svc = new MobilePushService(repo);
    svc.sender = jest.fn();
    await svc.notifyOrganization('o1', 'published');
    expect(svc.sender).not.toHaveBeenCalled();
    expect(repo.devicesForOrganization).not.toHaveBeenCalled();
  });

  it('sends in batches of 100 with a relative url and plain text', async () => {
    process.env.MOBILE_PUSH_ENABLED = 'true';
    const repo = makeRepo(tokens(250));
    const svc = new MobilePushService(repo);
    const sizes: number[] = [];
    let first: PushMessage | undefined;
    svc.sender = async (m) => {
      sizes.push(m.length);
      first = first || m[0];
      return m.map(() => ({ status: 'ok' as const }));
    };
    await svc.notifyOrganization('o1', 'failed');
    expect(sizes).toEqual([100, 100, 50]);
    expect(first!.data.url).toBe('/launches');
    expect(first!.title).toBe('Post failed');
    expect(/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(first!.title + first!.body)).toBe(false);
  });

  it('ignores an unsafe url and uses the default', async () => {
    process.env.MOBILE_PUSH_ENABLED = 'true';
    const repo = makeRepo(tokens(1));
    const svc = new MobilePushService(repo);
    let sent: PushMessage[] = [];
    svc.sender = async (m) => {
      sent = m;
      return [{ status: 'ok' }];
    };
    await svc.notifyOrganization('o1', 'published', 'https://evil.test/');
    expect(sent[0].data.url).toBe('/launches');
  });

  it('deletes tokens Expo reports as DeviceNotRegistered', async () => {
    process.env.MOBILE_PUSH_ENABLED = 'true';
    const t = tokens(3);
    const repo = makeRepo(t);
    const svc = new MobilePushService(repo);
    svc.sender = async () => [
      { status: 'ok' },
      { status: 'error', details: { error: 'DeviceNotRegistered' } },
      { status: 'error', details: { error: 'MessageRateExceeded' } },
    ];
    await svc.notifyOrganization('o1', 'reconnect');
    expect(repo.deleted).toEqual([[t[1]]]);
  });

  it('never throws, even when the sender or the database fails', async () => {
    process.env.MOBILE_PUSH_ENABLED = 'true';
    const repo = makeRepo(tokens(2));
    const svc = new MobilePushService(repo);
    svc.sender = async () => {
      throw new Error('network down');
    };
    await expect(svc.notifyOrganization('o1', 'published')).resolves.toBeUndefined();
    repo.devicesForOrganization.mockRejectedValue(new Error('db down'));
    await expect(svc.notifyOrganization('o1', 'published')).resolves.toBeUndefined();
  });
});

describe('classifyNotification', () => {
  it('maps the server notification subjects', () => {
    expect(classifyNotification('Your post has been published on X')).toBe('published');
    expect(classifyNotification('Error posting on x for Brand')).toBe('failed');
    expect(classifyNotification("We couldn't confirm your post on X")).toBe('failed');
    expect(classifyNotification("We couldn't post to x for B", 'because it\'s disabled')).toBe('failed');
    expect(classifyNotification("We couldn't post to x for B", 'because you need to reconnect it')).toBe('reconnect');
    expect(classifyNotification('Could not refresh your x channel')).toBe('reconnect');
    expect(classifyNotification('Welcome')).toBeNull();
  });
});
