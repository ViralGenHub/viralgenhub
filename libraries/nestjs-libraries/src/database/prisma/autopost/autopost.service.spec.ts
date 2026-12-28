import 'reflect-metadata';
import { HttpException } from '@nestjs/common';

jest.mock('@langchain/openai', () => ({
  ChatOpenAI: jest.fn().mockImplementation(() => ({})),
  DallEAPIWrapper: jest.fn().mockImplementation(() => ({})),
}));

// the service only needs the shape of its dependencies
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/posts/posts.service',
  () => ({
    PostsService: class {},
  })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  () => ({ IntegrationService: class {} })
);
const mockFailures = new Map<string, number>();
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: {
    incr: async (key: string) => {
      mockFailures.set(key, (mockFailures.get(key) || 0) + 1);
      return mockFailures.get(key);
    },
    expire: async () => 1,
  },
}));
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service',
  () => ({ SubscriptionService: class {} })
);

// no DNS in a unit test: one public feed host, everything else is "internal"
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator', () => ({
  isSafePublicHttpsUrl: jest.fn(
    async (url: string) => new URL(url).hostname === 'feed.example'
  ),
}));

import {
  AUTOPOST_GIVE_UP_AFTER,
  AutopostService,
  feedItemsToHandle,
  fetchPublicText,
  orderFeedItems,
} from './autopost.service';

const response = (status: number, headers: Record<string, string>, body = '') =>
  new Response(body, { status, headers });

describe('fetchPublicText, redirects', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as any;
  });

  it('re-validates a redirect hop and refuses one that leaves the public internet', async () => {
    fetchMock.mockResolvedValueOnce(
      response(302, { location: 'https://[::ffff:7f00:1]/feed.xml' })
    );
    await expect(fetchPublicText('https://feed.example/rss')).rejects.toThrow(
      'Blocked URL'
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it('follows a redirect that stays public and returns the body', async () => {
    fetchMock
      .mockResolvedValueOnce(response(301, { location: '/feed.xml' }))
      .mockResolvedValueOnce(response(200, {}, '<rss/>'));
    await expect(fetchPublicText('https://feed.example/rss')).resolves.toBe(
      '<rss/>'
    );
    expect(fetchMock.mock.calls[1][0]).toBe('https://feed.example/feed.xml');
  });

  it('refuses the feed address itself when it is not public', async () => {
    await expect(fetchPublicText('https://10.0.0.1/rss')).rejects.toThrow(
      'Blocked URL'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

const integration = (id: string, providerIdentifier: string) =>
  ({ id, providerIdentifier, organizationId: 'org' } as any);

const run = async (checkPlanPostsLimits: jest.Mock, onSlot = true) => {
  const posts = {
    findFreeDateTime: jest.fn().mockResolvedValue('2026-11-05T10:00:00'),
    checkPlanPostsLimits,
    createPost: jest.fn().mockResolvedValue([]),
  };
  const service = new AutopostService(
    {} as any,
    {} as any,
    {} as any,
    posts as any,
    {} as any
  );
  await service.schedulePost({
    integrations: [integration('i1', 'x'), integration('i2', 'bluesky')],
    description: 'hello',
    image: '',
    body: { onSlot },
    load: { url: 'https://example.com/a' },
  } as any);
  return posts;
};

describe('AutopostService.schedulePost, monthly X cap', () => {
  it('skips the X channel over its cap and keeps the others', async () => {
    const posts = await run(
      jest.fn().mockImplementation(async (_org, [body]) => {
        if (body.posts[0].settings.__type === 'x') {
          throw new HttpException('over', 402);
        }
      })
    );
    const [, body] = posts.createPost.mock.calls[0];
    expect(body.posts.map((p: any) => p.integration.id)).toEqual(['i2']);
  });

  it('creates nothing, and does not throw, when every channel is over', async () => {
    const posts = await run(
      jest.fn().mockRejectedValue(new HttpException('over', 402))
    );
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('rethrows errors that are not a plan limit', async () => {
    await expect(
      run(jest.fn().mockRejectedValue(new Error('db down')))
    ).rejects.toThrow('db down');
  });
});

describe('AutopostService.schedulePost, draft date', () => {
  const ok = () => jest.fn().mockResolvedValue(undefined);

  it('dates the draft on the next free slot when asked to', async () => {
    const posts = await run(ok(), true);
    expect(posts.createPost.mock.calls[0][1]).toMatchObject({
      type: 'draft',
      date: '2026-11-05T10:00:00Z',
    });
  });

  it('otherwise dates it now, still as a draft', async () => {
    const before = Date.now();
    const posts = await run(ok(), false);
    const body = posts.createPost.mock.calls[0][1];
    expect(body.type).toBe('draft');
    expect(Date.parse(body.date)).toBeGreaterThanOrEqual(before);
    expect(posts.findFreeDateTime).not.toHaveBeenCalled();
  });
});

const item = (n: number, date: string | undefined = `2026-12-0${n}T00:00:00Z`) => ({
  url: `https://example.com/${n}`,
  date,
  description: '',
});
const urls = (items: { url: string }[]) =>
  items.map((i) => Number(i.url.split('/').pop()));

describe('feed items', () => {
  it('orders newest first, one per link, without linkless items', () => {
    const items = [item(2), item(3), item(1), item(3), { url: '', description: '' }];
    expect(urls(orderFeedItems(items))).toEqual([3, 2, 1]);
  });

  it('keeps feed order for undated items, turning an oldest-first feed round', () => {
    const undated = (n: number) => ({ url: `https://example.com/${n}`, description: '' });
    expect(urls(orderFeedItems([undated(3), undated(2), undated(1)]))).toEqual([3, 2, 1]);
    expect(urls(orderFeedItems([item(1), undated(2), item(3)]))).toEqual([3, 2, 1]);
  });

  const feed = [9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => item(n));

  it('takes only the newest on the first run', () => {
    expect(urls(feedItemsToHandle(feed, ''))).toEqual([9]);
  });

  it('takes everything newer than the marker, oldest first, three at a time', () => {
    expect(urls(feedItemsToHandle(feed, feed[6].url))).toEqual([4, 5, 6]);
    expect(urls(feedItemsToHandle(feed, item(8).url))).toEqual([9]);
    expect(urls(feedItemsToHandle(feed, item(9).url))).toEqual([]);
  });

  it('takes only the newest three when the marker has left the feed', () => {
    expect(urls(feedItemsToHandle(feed, 'https://example.com/gone'))).toEqual([7, 8, 9]);
  });
});

describe('AutopostService.startAutopost', () => {
  const rss = (ns: number[]) =>
    `<rss version="2.0"><channel><title>t</title>${ns
      .map(
        (n) =>
          `<item><link>https://example.com/${n}</link><pubDate>${new Date(
            Date.UTC(2026, 11, n)
          ).toUTCString()}</pubDate></item>`
      )
      .join('')}</channel></rss>`;

  const make = (lastUrl: string, tier?: string) => {
    const row: any = {
      id: 'a1',
      organizationId: 'org',
      url: 'https://feed.example/rss',
      active: true,
      lastUrl,
      integrations: '[]',
      generateContent: false,
      content: 'New:',
      onSlot: false,
    };
    const repo: any = {
      getAutopost: jest.fn(async () => ({ ...row })),
      getAutoposts: jest.fn(async () => [row, { ...row, id: 'a2' }]),
      changeActive: jest.fn(async () => ({})),
      updateUrl: jest.fn(async (_id: string, url: string) => {
        row.lastUrl = url;
      }),
    };
    const temporal: any = { terminateWorkflow: jest.fn(async () => true) };
    const posts: any = {
      checkPlanPostsLimits: jest.fn().mockResolvedValue(undefined),
      createPost: jest.fn().mockResolvedValue([]),
    };
    const service = new AutopostService(
      repo,
      temporal,
      { getIntegrationsList: async () => [integration('i1', 'bluesky')] } as any,
      posts,
      {
        getSubscriptionByOrganizationId: async () =>
          tier ? { subscriptionTier: tier } : null,
      } as any
    );
    return { service, row, repo, temporal, posts };
  };
  const drafted = (posts: any) =>
    posts.createPost.mock.calls.map((c: any) =>
      Number(c[1].posts[0].value[0].content.split('/').pop())
    );

  const fetchMock = jest.fn();
  beforeEach(() => {
    mockFailures.clear();
    delete process.env.STRIPE_PUBLISHABLE_KEY;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () =>
      response(200, {}, rss([8, 7, 6, 5, 4, 3, 2, 1]))
    );
    global.fetch = fetchMock as any;
  });
  afterEach(() => delete process.env.STRIPE_PUBLISHABLE_KEY);

  it('drafts every newer item and the rest on the next run', async () => {
    const { service, row, posts } = make('https://example.com/1');
    await service.startAutopost('a1');
    expect(drafted(posts)).toEqual([2, 3, 4]);
    await service.startAutopost('a1');
    await service.startAutopost('a1');
    await service.startAutopost('a1');
    expect(drafted(posts)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(row.lastUrl).toBe('https://example.com/8');
  });

  it('keeps the progress made before a failure', async () => {
    const { service, row, posts } = make('https://example.com/5');
    posts.createPost
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('db down'));
    await expect(service.startAutopost('a1')).rejects.toThrow('db down');
    expect(row.lastUrl).toBe('https://example.com/6');
    posts.createPost.mockClear();
    await service.startAutopost('a1');
    expect(drafted(posts)).toEqual([7, 8]);
  });

  it('passes over an item only after about a day of failures', async () => {
    const { service, row, posts } = make('https://example.com/6');
    posts.createPost.mockImplementation(async (_o: string, body: any) => {
      if (body.posts[0].value[0].content.endsWith('/7')) {
        throw new Error('bad item');
      }
      return [];
    });
    for (let i = 1; i < AUTOPOST_GIVE_UP_AFTER; i++) {
      await expect(service.startAutopost('a1')).rejects.toThrow('bad item');
    }
    expect(row.lastUrl).toBe('https://example.com/6');
    await service.startAutopost('a1');
    expect(row.lastUrl).toBe('https://example.com/8');
  });

  it.each(['STANDARD', undefined])(
    'switches the workspace\'s autoposts off when the plan (%s) has none',
    async (tier) => {
      process.env.STRIPE_PUBLISHABLE_KEY = 'pk';
      const { service, repo, temporal, posts } = make('', tier);
      await service.startAutopost('a1');
      expect(posts.createPost).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(repo.changeActive.mock.calls).toEqual([
        ['org', 'a1', false],
        ['org', 'a2', false],
      ]);
      expect(temporal.terminateWorkflow).toHaveBeenCalledWith('autopost-a1');
    }
  );

  it('runs for a plan that has it', async () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk';
    const { service, repo, posts } = make('', 'TEAM');
    await service.startAutopost('a1');
    expect(drafted(posts)).toEqual([8]);
    expect(repo.changeActive).not.toHaveBeenCalled();
  });
});
