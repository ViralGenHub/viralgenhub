import 'reflect-metadata';
// bcrypt's native binding is not built in every checkout and is not under test
jest.mock('bcrypt', () => ({ hash: jest.fn(), compare: jest.fn() }));
import { BlueskyProvider } from './bluesky.provider';
import { NoPostNumbers } from './social.integrations.interface';
import { normaliseMetrics } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcome.metrics';

const URI = 'at://did:plc:abc123/app.bsky.feed.post/3kxyz';

const mockFetch = (status: number, body: unknown) => {
  const fn = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  (global as any).fetch = fn;
  return fn;
};

describe('BlueskyProvider.postAnalytics', () => {
  const realFetch = (global as any).fetch;
  afterEach(() => {
    (global as any).fetch = realFetch;
  });

  it('asks the public AppView for the stored at:// uri and maps the counts', async () => {
    const fetchMock = mockFetch(200, {
      posts: [{ uri: URI, likeCount: 12, repostCount: 3, replyCount: 2, quoteCount: 1 }],
    });
    const data = await new BlueskyProvider().postAnalytics('i', 't', URI, 7);

    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain('public.api.bsky.app/xrpc/app.bsky.feed.getPosts');
    expect(url).toContain(encodeURIComponent(URI));
    expect(data.map((d) => [d.label, d.data[0].total])).toEqual([
      ['Likes', '12'],
      ['Reposts', '3'],
      ['Replies', '2'],
      ['Quotes', '1'],
    ]);
  });

  it('has no Views row and normalises to total engagements', async () => {
    mockFetch(200, {
      posts: [{ likeCount: 12, repostCount: 3, replyCount: 2, quoteCount: 1 }],
    });
    const data = await new BlueskyProvider().postAnalytics('i', 't', URI, 7);
    expect(data.some((d) => d.label === 'Views')).toBe(false);
    const { numbers, metric } = normaliseMetrics('bluesky', data);
    expect(numbers.views).toBeNull();
    expect(numbers.likes).toBe(12);
    expect(numbers.comments).toBe(2);
    expect(numbers.shares).toBe(3);
    expect(metric).toBe('engagements');
  });

  it('a post the AppView no longer returns gives a reason, not an empty list', async () => {
    mockFetch(200, { posts: [] });
    await expect(
      new BlueskyProvider().postAnalytics('i', 't', URI, 7)
    ).rejects.toBeInstanceOf(NoPostNumbers);
  });

  it('a failing lookup throws (recorded as an error, retried later)', async () => {
    mockFetch(500, {});
    await expect(
      new BlueskyProvider().postAnalytics('i', 't', URI, 7)
    ).rejects.toThrow('500');
  });

  it('ignores ids that are not at:// uris without calling the network', async () => {
    const fetchMock = mockFetch(200, {});
    expect(await new BlueskyProvider().postAnalytics('i', 't', 'abc', 7)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
