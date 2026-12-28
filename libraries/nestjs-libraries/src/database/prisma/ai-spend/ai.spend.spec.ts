import { AiSpendRepository } from './ai.spend.repository';
import { AiBudgetError, AiSpendService, monthlyCapUsd, spendMonth } from './ai.spend.service';
import { microsFor, priceOf } from './ai.prices';
import { fakeTable, repo } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.test.fakes';

const make = () => {
  const calls = fakeTable();
  const spend = fakeTable([], [['month']]);
  const service = new AiSpendService(
    new AiSpendRepository(repo('aiCall', calls), repo('aiSpend', spend))
  );
  return { service, calls, spend };
};

const params = (model = 'claude-sonnet-5-5') => ({
  model,
  messages: [{ role: 'user' as const, content: 'hello' }],
  max_completion_tokens: 4000,
});

const answer = (usage: object = { prompt_tokens: 1000, completion_tokens: 100 }) => ({
  choices: [{ message: { content: '{"a":1}' } }],
  usage,
});

const client = (create: jest.Mock) => ({ chat: { completions: { create } } }) as any;
const who = { organizationId: 'o1', job: 'comment_draft' };
const month = spendMonth();

describe('shared AI cost record and cap', () => {
  const prev = process.env.AI_MONTHLY_USD;
  beforeEach(() => delete process.env.AI_MONTHLY_USD);
  afterAll(() => {
    process.env.AI_MONTHLY_USD = prev;
  });

  it('prices the listed models, and knows nothing about others', () => {
    expect(microsFor(priceOf('claude-sonnet-5-6', 10)!, { input: 1000, output: 100, cached: 400 })).toBe(2240);
    expect(priceOf('anthropic/claude-haiku-5.5', 10)).toBe(priceOf('claude-haiku-5-5', 10));
    expect(priceOf('claude-haiku-5-5', 100001)).toBeNull();
    expect(priceOf('gpt-4.1', 10)).toBeNull();
    expect(priceOf('toString', 10)).toBeNull();
  });

  it('reads the cap, 60 when unset or unreadable', () => {
    expect(monthlyCapUsd()).toBe(60);
    process.env.AI_MONTHLY_USD = 'lots';
    expect(monthlyCapUsd()).toBe(60);
    for (const none of ['0', '-5']) {
      process.env.AI_MONTHLY_USD = none;
      expect(monthlyCapUsd()).toBe(0);
    }
  });

  it('records tokens and dollars, never text, and settles the reservation', async () => {
    const { service, calls, spend } = make();
    const create = jest.fn().mockResolvedValue(
      answer({ prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 500 } })
    );
    const out: any = await service.meter(client(create), who).chat.completions.parse(params() as any);
    expect(out.choices[0].message.parsed).toEqual({ a: 1 });
    expect(calls.rows[0]).toMatchObject({
      organizationId: 'o1',
      job: 'comment_draft',
      model: 'claude-sonnet-5-5',
      inputTokens: 1000,
      outputTokens: 100,
      cachedTokens: 500,
      costMicros: 2050,
    });
    expect(JSON.stringify(calls.rows)).not.toContain('hello');
    expect(spend.rows[0].committedMicros).toBe(2050);
  });

  it('counts an unpriced model at the highest price, with no dollar figure', async () => {
    const { service, calls, spend } = make();
    await service.meter(client(jest.fn().mockResolvedValue(answer())), who).chat.completions.create(params('gpt-4.1'));
    expect(calls.rows[0].costMicros).toBeNull();
    expect(spend.rows[0].committedMicros).toBe(12000);
    expect(await service.monthSummary('o1', ['comment_draft'], 1)).toMatchObject({
      calls: 1,
      usd: null,
      averageUsd: null,
    });
  });

  it('lets only one of two calls at the same moment take the last of the cap', async () => {
    const { service, spend } = make();
    // room for one reservation of about $0.04, not two
    process.env.AI_MONTHLY_USD = '0.05';
    const create = jest.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return answer();
    });
    const metered = service.meter(client(create as any), who);
    const out = await Promise.allSettled([
      metered.chat.completions.create(params()),
      metered.chat.completions.create(params()),
    ]);
    expect(out.map((o) => o.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((out.find((o) => o.status === 'rejected') as any).reason).toBeInstanceOf(AiBudgetError);
    expect(create).toHaveBeenCalledTimes(1);
    expect(spend.rows[0].committedMicros).toBeLessThanOrEqual(50000);
  });

  it('records a cut-off answer before failing on it', async () => {
    const { service, calls } = make();
    const create = jest.fn().mockResolvedValue({ choices: [{ message: { content: '{"a":' } }], usage: { prompt_tokens: 5, completion_tokens: 4000 } });
    await expect(service.meter(client(create), who).chat.completions.parse(params() as any)).rejects.toThrow();
    expect(calls.rows[0].outputTokens).toBe(4000);
  });

  it('frees the reservation on an error answer, keeps it when nothing came back', async () => {
    const refused = make();
    await expect(
      refused.service
        .meter(client(jest.fn().mockRejectedValue(Object.assign(new Error('no'), { status: 429 }))), who)
        .chat.completions.create(params())
    ).rejects.toThrow('no');
    expect(refused.spend.rows[0].committedMicros).toBe(0);
    expect(refused.calls.rows).toHaveLength(0);
    const lost = make();
    await expect(
      lost.service
        .meter(client(jest.fn().mockRejectedValue(new Error('timeout'))), who)
        .chat.completions.create(params())
    ).rejects.toThrow('timeout');
    expect(lost.spend.rows[0].committedMicros).toBeGreaterThan(40000);
    expect(lost.calls.rows).toHaveLength(1);
    expect(await lost.service.monthSummary('o1', ['comment_draft'], 0)).toMatchObject({
      calls: 1,
      suggestions: 0,
      upTo: true,
      averageUsd: null,
    });
  });

  it('never puts the answer into an error', async () => {
    const { service } = make();
    const create = jest.fn().mockResolvedValue({ choices: [{ message: { content: 'viewer words' } }], usage: { prompt_tokens: 1 } });
    const error = await service
      .meter(client(create), who)
      .chat.completions.parse(params() as any)
      .catch((e: Error) => e);
    expect((error as any).message).not.toContain('viewer');
  });

  it('warns once a month at 80 per cent', async () => {
    const { service, spend } = make();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    spend.rows.push({ month, committedMicros: 48_000_000, warnedAt: null });
    const metered = service.meter(client(jest.fn().mockResolvedValue(answer())), who);
    await metered.chat.completions.create(params());
    await metered.chat.completions.create(params());
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('sums only the asked workspace, month and jobs', async () => {
    const { service, calls } = make();
    calls.rows.push(
      { organizationId: 'o1', month, job: 'comment_sort', costMicros: 100 },
      { organizationId: 'o1', month, job: 'comment_draft', costMicros: 900 },
      { organizationId: 'o1', month, job: 'idea_draft', costMicros: 5000 },
      { organizationId: 'o2', month, job: 'comment_draft', costMicros: 7000 },
      { organizationId: 'o1', month: '2000-01', job: 'comment_draft', costMicros: 7000 }
    );
    expect(await service.monthSummary('o1', ['comment_sort', 'comment_draft'], 4)).toEqual({
      month,
      calls: 2,
      suggestions: 4,
      upTo: false,
      usd: 0.001,
      averageUsd: 0.00025,
    });
  });
});
