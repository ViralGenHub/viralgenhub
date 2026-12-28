import {
  likeComment,
  listComments,
  PlatformContext,
  PlatformError,
  replyToComment,
  usageWarning,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.platform';
import { fakeFetch } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.test.fakes';

const ctx = (provider: PlatformContext['provider'], fetch: any, token = 'TOKEN'): PlatformContext => ({
  provider,
  token,
  ownId: 'page1',
  ownHandle: 'ourhandle',
  fetch,
});

describe('comment platform adapter (mocked APIs)', () => {
  it('reads a Facebook thread and marks our own replies', async () => {
    const { fn, calls } = fakeFetch([
      ['GET', 'page1_p/comments', {
        data: [
          { id: 'c1', message: 'Hi?', from: { id: 'u1', name: 'A' }, created_time: '2026-12-28T10:00:00+0000' },
          { id: 'r1', message: 'Hello', from: { id: 'page1' }, parent: { id: 'c1' }, created_time: '2026-12-28T11:00:00+0000' },
        ],
        paging: { next: 'https://evil.example/steal' },
      }],
    ]);
    const list = await listComments(ctx('facebook', fn), 'page1_p');
    expect(list.comments.map((c) => [c.externalId, c.threadId, c.isOurs])).toEqual([
      ['c1', 'c1', false],
      ['r1', 'c1', true],
    ]);
    // a next link to another host is never followed
    expect(calls).toHaveLength(1);
    expect(list.truncated).toBe(false);
  });

  it('reads Instagram replies and knows our handle', async () => {
    const { fn } = fakeFetch([
      ['GET', 'm1/comments', {
        data: [{ id: 'c1', text: 'nice', username: 'fan', timestamp: '2026-12-28T10:00:00+0000',
          replies: { data: [{ id: 'r1', text: 'ty', username: 'OurHandle', timestamp: '2026-12-28T10:05:00+0000' }] } }],
      }],
    ]);
    const list = await listComments(ctx('instagram', fn, 'page___user'), 'm1');
    expect(list.comments.map((c) => [c.threadId, c.isOurs])).toEqual([['c1', false], ['c1', true]]);
    expect(fn.mock.calls[0][0]).not.toContain('access_token');
    expect((fn.mock.calls[0][1] as any).headers.Authorization).toBe('Bearer page');
  });

  it('reads every YouTube reply when a thread has more than it returns', async () => {
    const snippet = (id: string, author: string) => ({
      id,
      snippet: { textOriginal: id, authorChannelId: { value: author }, publishedAt: '2026-12-28T10:00:00Z' },
    });
    const { fn, calls } = fakeFetch([
      ['GET', '/commentThreads?', { items: [{ snippet: { totalReplyCount: 2, topLevelComment: snippet('t1', 'u1') } }] }],
      ['GET', '/comments?', { items: [snippet('r1', 'u2'), snippet('r2', 'page1')] }],
    ]);
    const list = await listComments(ctx('youtube', fn), 'vid');
    expect(list.comments.map((c) => [c.externalId, c.threadId, c.isOurs])).toEqual([
      ['t1', 't1', false],
      ['r1', 't1', false],
      ['r2', 't1', true],
    ]);
    expect(calls[0].headers.Authorization).toBe('Bearer TOKEN');
  });

  it('replies under the top comment on each platform', async () => {
    for (const [provider, part] of [
      ['facebook', 'c1/comments'],
      ['instagram', 'c1/replies'],
      ['youtube', '/comments?part=snippet'],
    ] as const) {
      const { fn, calls } = fakeFetch([['POST', part, { id: 'new' }]]);
      expect((await replyToComment(ctx(provider, fn), 'c1', 'Thanks')).value).toBe('new');
      expect(calls).toHaveLength(1);
    }
  });

  it('likes on Facebook only', async () => {
    const { fn } = fakeFetch([['POST', 'c1/likes', { success: true }]]);
    await likeComment(ctx('facebook', fn), 'c1');
    await expect(likeComment(ctx('youtube', fn), 'c1')).rejects.toThrow(PlatformError);
    await expect(likeComment(ctx('instagram', fn), 'c1')).rejects.toThrow(PlatformError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('turns an API error into a PlatformError without the token, and never retries', async () => {
    const { fn } = fakeFetch([
      ['POST', 'c1/comments', { error: { message: 'blocked https://graph.facebook.com/x?access_token=SECRETSECRETSECRETSECRETSECRETSECRET' } }, 400],
    ]);
    const error = await replyToComment(ctx('facebook', fn), 'c1', 'x').catch((e) => e);
    expect(error).toBeInstanceOf(PlatformError);
    expect(error.message).not.toContain('SECRET');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('reports a warning when a Meta rate limit is nearly used up', () => {
    expect(usageWarning(new Headers({ 'x-app-usage': '{"call_count":85,"total_time":1}' }))).toContain('85%');
    expect(usageWarning(new Headers({ 'x-app-usage': '{"call_count":10}' }))).toBeNull();
  });
});
