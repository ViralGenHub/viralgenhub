const create = jest.fn();
jest.mock('@gitroom/nestjs-libraries/ai/ai.config', () => ({
  ...jest.requireActual('@gitroom/nestjs-libraries/ai/ai.config'),
  openAiTextClient: () => ({ chat: { completions: { create } } }),
}));

import { CommentModel } from './comment.ai';
import { AiSpendRepository } from '../ai-spend/ai.spend.repository';
import { AiSpendService } from '../ai-spend/ai.spend.service';
import { fakeTable, repo } from './comments.test.fakes';

const input = { post: 'p', recentReplies: [], thread: [{ from: 'viewer' as const, text: 'q?', target: true }] };
const says = (content: object) => ({
  choices: [{ message: { content: JSON.stringify(content) } }],
  usage: { prompt_tokens: 100, completion_tokens: 10 },
});

describe('the two model calls', () => {
  const prev = { ...process.env };
  afterAll(() => {
    process.env = prev;
  });

  it.each([
    ['openai', 'max_completion_tokens'],
    ['anthropic', 'max_completion_tokens'],
    ['openrouter', 'max_tokens'],
  ])('use their own models and are recorded on %s', async (provider, limit) => {
    process.env.AI_PROVIDER = provider;
    process.env.AI_API_KEY = 'test';
    process.env.COMMENT_SORT_MODEL = 'claude-haiku-5-5';
    process.env.COMMENT_DRAFT_MODEL_INHOUSE = 'claude-opus-5-6';
    const calls = fakeTable();
    const model = new CommentModel(
      new AiSpendService(
        new AiSpendRepository(repo('aiCall', calls), repo('aiSpend', fakeTable([], [['month']])))
      )
    );
    const caller = { organizationId: 'o1', inHouse: true };
    create.mockReset();
    create.mockResolvedValueOnce(
      says({ category: 'question', needs_answer: true, answered_by_other_viewer: false, translation: null, language: 'en' })
    );
    create.mockResolvedValueOnce(says({ category: 'question', answerable_from_post: true, reply: 'Yes.' }));
    expect((await model.sort(input, caller)).needs_answer).toBe(true);
    expect((await model.draft(input, caller)).reply).toBe('Yes.');
    expect(create.mock.calls.map((c) => c[0].model)).toEqual(['claude-haiku-5-5', 'claude-opus-5-6']);
    expect(create.mock.calls.every((c) => c[0][limit] > 0 && c[1].maxRetries === 0)).toBe(true);
    expect(calls.rows.map((r) => [r.job, r.organizationId, r.costMicros])).toEqual([
      ['comment_sort', 'o1', 15],
      ['comment_draft', 'o1', 600],
    ]);
  });
});
