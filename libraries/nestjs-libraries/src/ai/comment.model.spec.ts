import { commentModel } from './ai.config';

describe('model per comment job', () => {
  const prev = { ...process.env };
  beforeEach(() => {
    for (const name of [
      'AI_PROVIDER',
      'AI_TEXT_MODEL',
      'AI_FAST_MODEL',
      'COMMENT_SORT_MODEL',
      'COMMENT_DRAFT_MODEL',
      'COMMENT_DRAFT_MODEL_INHOUSE',
    ]) {
      delete process.env[name];
    }
    process.env.AI_TEXT_MODEL = 'text-model';
    process.env.AI_FAST_MODEL = 'fast-model';
  });
  afterAll(() => {
    process.env = prev;
  });

  it('keeps the old models while the new settings are unset', () => {
    expect(commentModel('sort', true)).toBe('fast-model');
    expect(commentModel('draft', true)).toBe('text-model');
    expect(commentModel('draft', false)).toBe('text-model');
  });

  it('takes each job and plan from its own setting', () => {
    process.env.COMMENT_SORT_MODEL = 'sorter';
    process.env.COMMENT_DRAFT_MODEL = 'drafter';
    expect(commentModel('draft', true)).toBe('drafter');
    process.env.COMMENT_DRAFT_MODEL_INHOUSE = 'ours';
    expect(commentModel('sort', true)).toBe('sorter');
    expect(commentModel('draft', true)).toBe('ours');
    expect(commentModel('draft', false)).toBe('drafter');
  });
});
