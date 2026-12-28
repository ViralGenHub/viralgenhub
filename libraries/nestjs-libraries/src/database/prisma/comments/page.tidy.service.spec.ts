jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: null }));

import { CommentsService } from './comments.service';
import { PageTidyService } from './page.tidy.service';
import { fakeFetch, fakeTable, repo } from './comments.test.fakes';
import { ago, world } from './comments.spec.setup';

const post = (id: number, reactions: number, days = 60, hidden = false) => ({
  id: `1_${id}`,
  message: `post ${id}`,
  created_time: ago(days * 24).toISOString(),
  is_hidden: hidden,
  reactions: { summary: { total_count: reactions } },
});
const PAGE = [...Array.from({ length: 10 }, (_, i) => post(i, 40)), post(90, 0), post(91, 1), post(92, 0, 3), post(93, 0, 60, true)];

const make = (write: any = { success: true }, status = 200, headers: any = {}) => {
  const w = world();
  const actions = fakeTable();
  const service = new PageTidyService(
    new CommentsService(w.repository, w.integrationService, w.refresh),
    repo('pageTidyAction', actions)
  );
  const f = fakeFetch([
    ['GET', 'published_posts', { data: PAGE }],
    ['GET', 'fields=is_hidden', { is_hidden: true }],
    ['POST', '/1_', write, status, headers],
  ]);
  global.fetch = f.fn as any;
  return { ...w, service, actions, fetch: f };
};

describe('page tidy-up', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('lists old posts far below the middle, with reasons, and changes nothing', async () => {
    const { service, fetch } = make();
    const out = await service.check('o1', 'i1');
    expect(out.candidates.map((c) => c.id)).toEqual(['1_90', '1_91']);
    expect(out.candidates[0].reasons[1]).toContain('middle post has 40');
    expect(fetch.calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('hides an approved batch with timeline_visibility, checks is_hidden, never deletes', async () => {
    const { service, fetch, actions } = make();
    const out = await service.hide('o1', 'u1', 'i1', ['1_90']);
    expect(out).toEqual({ done: ['1_90'], stopped: null });
    const write = fetch.calls.find((c) => c.method === 'POST')!;
    expect(write.body).toEqual({ timeline_visibility: 'hidden' });
    expect(fetch.calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(actions.rows[0]).toMatchObject({ action: 'hide', status: 'DONE', userId: 'u1' });
    expect((await service.check('o1', 'i1')).hidden).toEqual(['1_90']);
  });

  it('refuses a post the check does not list, and another workspace page', async () => {
    const { service, fetch } = make();
    await expect(service.hide('o1', 'u', 'i1', ['1_0'])).rejects.toMatchObject({ status: 400 });
    await expect(service.hide('o1', 'u', 'i2', ['1_90'])).rejects.toMatchObject({ status: 404 });
    await expect(service.unhide('o1', 'u', 'i1', ['1_90'])).rejects.toMatchObject({ status: 400 });
    expect(fetch.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('stops the batch at the first error', async () => {
    const { service, fetch, actions } = make({ error: { message: 'no' } }, 400);
    await expect(service.hide('o1', 'u', 'i1', ['1_90', '1_91'])).rejects.toMatchObject({ status: 424 });
    expect(fetch.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(actions.rows).toEqual([expect.objectContaining({ status: 'FAILED' })]);
  });

  it('stops the batch at a warning', async () => {
    const { service } = make({ success: true }, 200, { 'x-page-usage': '{"total_time":90}' });
    const out = await service.hide('o1', 'u', 'i1', ['1_90', '1_91']);
    expect(out.done).toEqual(['1_90']);
    expect(out.stopped).toContain('90%');
  });
});
