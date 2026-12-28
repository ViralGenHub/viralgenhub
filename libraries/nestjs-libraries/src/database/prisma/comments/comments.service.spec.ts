jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: null }));

import { CommentsService } from './comments.service';
import { fakeFetch } from './comments.test.fakes';
import { ago, comment, fbComment, world } from './comments.spec.setup';

const make = () => {
  const w = world();
  return { ...w, service: new CommentsService(w.repository, w.integrationService, w.refresh) };
};

const mockPlatform = (routes: Parameters<typeof fakeFetch>[0]) => {
  const f = fakeFetch(routes);
  global.fetch = f.fn as any;
  return f;
};

describe('CommentsService', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('stores recent comments of our own posts, sorted, and drops old and deleted ones', async () => {
    const { service, items } = make();
    items.rows.push(comment({ id: 'gone', externalId: 'gone' }));
    mockPlatform([
      ['GET', 'rel-p1/comments', { data: [
        fbComment('c1', 'How many moons?'),
        fbComment('c2', 'old', { created_time: ago(24 * 31).toISOString() }),
      ] }],
    ]);
    await service.sync('o1', 'i1');
    expect(items.rows.map((r) => [r.externalId, r.category, r.organizationId])).toEqual([['c1', 'question', 'o1']]);
    expect(items.rows[0].authorKey).not.toContain('u1');
  });

  it('does not let one workspace sync, read, reply to or like another workspace comments', async () => {
    const { service, items, sends } = make();
    items.rows.push(comment({ id: 'theirs', organizationId: 'o2', integrationId: 'i2', postId: 'p2' }));
    const { fn } = mockPlatform([]);
    await expect(service.sync('o1', 'i2')).rejects.toMatchObject({ status: 404 });
    expect((await service.inbox('o1', {})).threads).toEqual([]);
    expect((await service.inbox('o1', { integrationId: 'i2' })).threads).toEqual([]);
    await expect(service.reply('o1', 'u', 'theirs', 'hi')).rejects.toMatchObject({ status: 404 });
    await expect(service.like('o1', 'u', 'theirs')).rejects.toMatchObject({ status: 404 });
    expect(fn).not.toHaveBeenCalled();
    expect(sends.rows).toHaveLength(0);
    expect((await service.inbox('o2', {})).threads).toHaveLength(1);
  });

  it('sends a reply once, logs it and shows it as ours', async () => {
    const { service, items, sends } = make();
    items.rows.push(comment());
    const { fn } = mockPlatform([['POST', 'c1/comments', { id: 'mine' }]]);
    await service.reply('o1', 'user1', 'k1', ' 292 known ones ');
    await expect(service.reply('o1', 'user1', 'k1', '292 known ones')).rejects.toMatchObject({ status: 409 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sends.rows[0]).toMatchObject({ status: 'SENT', mode: 'manual', kind: 'reply', userId: 'user1' });
    const [thread] = (await service.inbox('o1', {})).threads;
    expect(thread.answered).toBe(true);
    expect(thread.comments[1]).toMatchObject({ isOurs: true, text: '292 known ones' });
  });

  it('logs a failed send and allows it to be tried again', async () => {
    const { service, items, sends } = make();
    items.rows.push(comment());
    mockPlatform([['POST', 'c1/comments', { error: { message: 'nope' } }, 400]]);
    await expect(service.reply('o1', 'u', 'k1', 'x')).rejects.toMatchObject({ status: 424 });
    expect(sends.rows[0]).toMatchObject({ status: 'FAILED', dedupeKey: null, error: 'nope' });
  });

  it('likes on Facebook, never a sensitive comment whatever the stored label says', async () => {
    const { service, items, integrations } = make();
    items.rows.push(
      comment(),
      comment({ id: 'k2', externalId: 'c2', threadId: 'c2', text: 'Praise God', category: 'thanks' })
    );
    const { fn } = mockPlatform([['POST', 'c1/likes', { success: true }]]);
    await service.like('o1', 'u', 'k1');
    await expect(service.like('o1', 'u', 'k2')).rejects.toMatchObject({ status: 409 });
    integrations.rows[0].providerIdentifier = 'youtube';
    await expect(service.like('o1', 'u', 'k1')).rejects.toMatchObject({ status: 400 });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('deletes comment text after 30 days and keeps the send log without words or author', async () => {
    const { service, items, sends } = make();
    items.rows.push(comment({ commentedAt: ago(24 * 31) }), comment({ id: 'k2', externalId: 'c2' }));
    sends.rows.push({ id: 's', createdAt: ago(24 * 31), text: 'hi', authorKey: 'h', status: 'SENT' });
    await service.purge();
    expect(items.rows.map((r) => r.id)).toEqual(['k2']);
    expect(sends.rows[0]).toMatchObject({ text: null, authorKey: null, status: 'SENT' });
  });
});
