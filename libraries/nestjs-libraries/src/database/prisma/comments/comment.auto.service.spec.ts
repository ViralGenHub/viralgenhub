jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: null }));
jest.mock('@gitroom/nestjs-libraries/ai/ai.config', () => ({
  aiTextEnabled: () => true,
  aiTextConfig: () => ({ textModel: 'm' }),
  openAiTextClient: () => ({}),
  structuredParse: jest.fn(),
}));

import { CommentsService } from './comments.service';
import { CommentSuggestService } from './comment.suggest.service';
import { CommentAutoService, delayMinutes } from './comment.auto.service';
import { AiBudgetError } from '../ai-spend/ai.spend.service';
import { capReason } from './comment.caps';
import { fakeFetch } from './comments.test.fakes';
import { ago, fakeModel, fbComment, world } from './comments.spec.setup';

const sent = (n: number, minutesAgo: number, postId = 'p', authorKey = 'x') =>
  Array.from({ length: n }, (_, i) => ({ createdAt: ago(minutesAgo / 60), postId, authorKey: `${authorKey}${i}` }));
const next = { postId: 'p', authorKey: 'me', followUp: false, hitMode: false, onPost: 0 };

describe('automatic reply limits', () => {
  it('holds 6 an hour, 30 a day and 12 a post; hit mode raises only the post limit', () => {
    expect(capReason(sent(5, 10), next)).toBeNull();
    expect(capReason(sent(6, 10), next)).toBe('hour');
    expect(capReason(sent(5, 120), { ...next, onPost: 12 })).toBe('post');
    expect(capReason(sent(5, 120), { ...next, onPost: 12, hitMode: true })).toBeNull();
    // the daily channel limit wins: a hit post cannot go past it
    expect(capReason([], { ...next, onPost: 30, hitMode: true })).toBe('post');
    expect(capReason(sent(30, 120, 'other'), { ...next, hitMode: true })).toBe('day');
    expect(capReason(sent(30, 25 * 60), next)).toBeNull();
  });

  it('answers one person once a day, three times if they follow up', () => {
    const mine = (n: number) => sent(n, 120).map((s) => ({ ...s, authorKey: 'me' }));
    expect(capReason(mine(1), next)).toBe('person');
    expect(capReason(mine(2), { ...next, followUp: true })).toBeNull();
    expect(capReason(mine(3), { ...next, followUp: true })).toBe('person');
    expect(capReason([], { ...next, authorKey: null })).toBe('person');
  });
});

const make = (comments: [string, string][], opts: { post?: any; model?: object } = {}) => {
  const w = world();
  const service = new CommentsService(w.repository, w.integrationService, w.refresh);
  const model = fakeModel({
    category: 'question',
    answered_by_other_viewer: false,
    answerable_from_post: true,
    translation: null,
    language: 'en',
    reply: 'All 292 known ones, as the post says.',
    ...opts.model,
  });
  const suggest = new CommentSuggestService(service, w.repository, model as any, w.brandService);
  const auto = new CommentAutoService(service, w.repository, suggest);
  w.channels.rows.push({ integrationId: 'i1', organizationId: 'o1', autoEnabled: true, hitMode: false, enabledAt: ago(10) });
  let n = 0;
  const f = fakeFetch([
    ['GET', 'rel-p1/comments', {
      data: comments.map(([id, text]) => fbComment(id, text, { from: { id: `u-${id}` } })),
    }],
    opts.post || ['POST', '/comments', () => ({ id: `mine-${++n}` })],
  ]);
  global.fetch = f.fn as any;
  return { ...w, auto, model, fetch: f, posts_: () => f.calls.filter((c) => c.method === 'POST') };
};

describe('automatic replies', () => {
  const realFetch = global.fetch;
  const prev = { ...process.env };
  beforeEach(() => {
    process.env.COMMENT_AUTO_ENABLED = 'true';
    process.env.COMPANION_ORGS = 'o1,o2';
  });
  afterEach(() => {
    global.fetch = realFetch;
    process.env = { ...prev };
  });

  it('does nothing at all unless the server switch is on', async () => {
    delete process.env.COMMENT_AUTO_ENABLED;
    const { auto, fetch } = make([['c1', 'How many moons?']]);
    expect(await auto.run()).toEqual({ sent: 0 });
    expect(fetch.calls).toHaveLength(0);
  });

  it('does nothing for a channel that did not opt in, or a plan without it', async () => {
    const off = make([['c1', 'How many moons?']]);
    off.channels.rows[0].autoEnabled = false;
    await off.auto.run();
    const downgraded = make([['c1', 'How many moons?']]);
    downgraded.organizations.rows[0].subscription.subscriptionTier = 'TEAM';
    await downgraded.auto.run();
    expect(off.fetch.calls).toHaveLength(0);
    expect(downgraded.fetch.calls).toHaveLength(0);
  });

  it('answers a simple question once, after a pause, and logs it', async () => {
    const { auto, sends, posts_, model } = make([['c1', 'How many moons?']]);
    expect(delayMinutes('c1')).toBeGreaterThanOrEqual(4);
    expect(await auto.run()).toEqual({ sent: 1 });
    expect(await auto.run()).toEqual({ sent: 0 });
    expect(posts_()).toHaveLength(1);
    expect(model.draft).toHaveBeenCalledTimes(1);
    expect(sends.rows[0]).toMatchObject({ mode: 'auto', status: 'SENT', text: 'All 292 known ones, as the post says.' });
  });

  it('never answers sensitive, critical, spam or non-English comments', async () => {
    const { auto, posts_, model } = make([
      ['c1', 'Is God behind this?'],
      ['c2', 'This is wrong'],
      ['c3', 'DM me for crypto?'],
      ['c4', '¿Cuántas lunas tiene el planeta?'],
    ]);
    await auto.run();
    expect(model.sort).not.toHaveBeenCalled();
    expect(posts_()).toHaveLength(0);
  });

  it('leaves a question the post cannot answer, and one the model calls sensitive', async () => {
    const hard = make([['c1', 'How many moons?']], { model: { answerable_from_post: false } });
    await hard.auto.run();
    const sensitive = make([['c1', 'How many moons?']], { model: { category: 'sensitive' } });
    await sensitive.auto.run();
    expect(hard.posts_()).toHaveLength(0);
    expect(sensitive.posts_()).toHaveLength(0);
  });

  it('stops the channel at the first platform error', async () => {
    const { auto, channels, posts_ } = make(
      [['c1', 'How many moons?'], ['c2', 'How many rings?']],
      { post: ['POST', '/comments', { error: { message: 'temporarily blocked' } }, 400] }
    );
    await auto.run();
    await auto.run();
    expect(posts_()).toHaveLength(1);
    expect(channels.rows[0]).toMatchObject({ autoEnabled: false, stoppedReason: 'temporarily blocked' });
  });

  it('stops the channel at a rate limit warning, after logging the reply that went out', async () => {
    const { auto, channels, sends, posts_ } = make(
      [['c1', 'How many moons?'], ['c2', 'How many rings?']],
      { post: ['POST', '/comments', { id: 'mine' }, 200, { 'x-app-usage': '{"call_count":95}' }] }
    );
    await auto.run();
    expect(posts_()).toHaveLength(1);
    expect(sends.rows[0].status).toBe('SENT');
    expect(channels.rows[0].autoEnabled).toBe(false);
  });

  it('sends at most six in an hour', async () => {
    const { auto, sends, posts_ } = make([['c1', 'How many moons?']]);
    for (let i = 0; i < 6; i++) {
      sends.rows.push({ integrationId: 'i1', postId: 'z', authorKey: `a${i}`, kind: 'reply', status: 'SENT', createdAt: ago(0.1) });
    }
    await auto.run();
    expect(posts_()).toHaveLength(0);
  });

  it('turns everything off for one workspace only', async () => {
    const { auto, channels } = make([]);
    channels.rows.push({ integrationId: 'i2', organizationId: 'o2', autoEnabled: true });
    await auto.offAll('o1');
    expect(channels.rows.map((c) => c.autoEnabled)).toEqual([false, true]);
    await expect(auto.setChannel('o1', { integrationId: 'i2', enabled: false })).rejects.toMatchObject({ status: 404 });
  });

  it('never gives the drafter saved facts, only the tone, and sends nothing from them', async () => {
    const { auto, brandService, model, posts_ } = make([['c1', 'How many rings?']], { model: { reply: 'There are 7 main rings.' } });
    await brandService.save('o1', 'u', { voice: 'Warm.', facts: ['Saturn has 7 main rings.'] });
    await auto.run();
    expect(model.draft.mock.calls[0][0].brand).toEqual({ voice: 'Warm.', facts: [], avoid: [] });
    expect(posts_()).toHaveLength(0);
  });

  it('does not raise a topic we avoid', async () => {
    const { auto, brandService, posts_ } = make([['c1', 'How many moons?']], { model: { reply: 'Saturn has 292 known moons.' } });
    await brandService.save('o1', 'u', { avoid: ['moons'] });
    await auto.run();
    expect(posts_()).toHaveLength(0);
  });

  it.each(['sort', 'draft'] as const)('gives up on a comment after %s fails twice, and goes on', async (step) => {
    const { auto, model, items, usage, posts_ } = make([['c1', 'How many moons?'], ['c2', 'How many rings?']]);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const real = model[step].getMockImplementation()!;
    model[step].mockImplementation(async (input: any, ...rest: any[]) => {
      if (input.thread[0].text === 'How many moons?') {
        throw new TypeError('quoted viewer words');
      }
      return real(input, ...rest);
    });
    await auto.run();
    expect(items.rows.find((r) => r.externalId === 'c1')!.autoCheckedAt).toBeFalsy();
    await auto.run();
    expect(items.rows.find((r) => r.externalId === 'c1')!.autoCheckedAt).toBeTruthy();
    expect(posts_()).toHaveLength(1);
    const calls = model[step].mock.calls.length;
    await auto.run();
    expect(model[step].mock.calls.length).toBe(calls);
    expect(usage.rows[0]).toMatchObject({ used: 1, delivered: 1 });
    expect(warn.mock.calls.join()).toContain('TypeError');
    expect(warn.mock.calls.join()).not.toContain('viewer words');
    warn.mockRestore();
  });

  it('stops at the budget without giving up on the comment', async () => {
    const { auto, model, items, posts_ } = make([['c1', 'How many moons?']]);
    model.sort.mockRejectedValue(new AiBudgetError());
    await auto.run();
    expect(posts_()).toHaveLength(0);
    expect(items.rows[0].autoCheckedAt).toBeFalsy();
  });
});
