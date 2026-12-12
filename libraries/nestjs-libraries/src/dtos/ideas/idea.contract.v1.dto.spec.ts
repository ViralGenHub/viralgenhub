import 'reflect-metadata';
import { parseIdeaContracts } from './idea.contract.v1.dto';

const good = (over: Record<string, any> = {}): any => ({
  contract_version: 1,
  id: 'oe_example_youtube_0123456789',
  brand: 'Example Brand',
  created: '2026-12-01T10:00:00Z',
  source: {
    platform: 'youtube',
    url: 'https://example.com/v/1',
    channel: 'Example Channel',
    outlier_score: 5.2,
    percentile: null,
    published: '2026-12-01T09:00:00Z',
  },
  why: ['a reason'],
  score: 0.7,
  factors: { timing: { value: 1, weight: 0.5, reason: 'tonight' } },
  expires_at: '2026-12-20T00:00:00Z',
  target_platforms: [{ platform: 'tiktok', transfer_prob: 0.68, n: 41, note: '' }],
  format_class: 'short_loop',
  blueprint_ref: null,
  topic: 'Example topic',
  claim: null,
  status: 'new',
  provenance: { engine: 'example', generated_at: '2026-12-01T10:00:00Z', inputs: ['a'] },
  ...over,
});

const code = async (body: any) => {
  try {
    await parseIdeaContracts(body);
    return null;
  } catch (e: any) {
    return { status: e.getStatus(), ...e.getResponse() };
  }
};

describe('parseIdeaContracts (idea contract v1)', () => {
  it('accepts one object and a batch', async () => {
    expect(await parseIdeaContracts(good())).toHaveLength(1);
    expect(await parseIdeaContracts({ ideas: [good(), good()] })).toHaveLength(2);
  });

  it('rejects another contract version with 422 unsupported_contract_version', async () => {
    expect(await code(good({ contract_version: 2 }))).toMatchObject({
      status: 422,
      code: 'unsupported_contract_version',
    });
  });

  it.each(['transcript', 'title', 'caption', 'description'])(
    'rejects a stray %s key with 422 and does not echo it',
    async (key) => {
      const r = await code(good({ [key]: 'copied source text' }));
      expect(r).toMatchObject({ status: 422, code: 'invalid_idea' });
      expect(JSON.stringify(r)).not.toContain('copied source text');
    }
  );

  it('rejects a stray key inside source', async () => {
    const g = good();
    g.source.title = 'x';
    expect(await code(g)).toMatchObject({ status: 422 });
  });

  it('rejects topic over 200, claim over 300, why over 8 items', async () => {
    expect(await code(good({ topic: 'x'.repeat(201) }))).toMatchObject({ status: 422, field: 'topic' });
    expect(await code(good({ claim: 'x'.repeat(301) }))).toMatchObject({ status: 422, field: 'claim' });
    expect(await code(good({ why: Array(9).fill('a') }))).toMatchObject({ status: 422, field: 'why' });
  });

  it('rejects a non-http source url', async () => {
    const g = good();
    g.source.url = 'javascript:alert(1)';
    expect(await code(g)).toMatchObject({ status: 422, field: 'source.url' });
  });

  it('rejects more than 12 factors and a bad factor shape', async () => {
    const many: any = {};
    for (let i = 0; i < 13; i++) many[`f${i}`] = { value: 1, weight: 1, reason: 'r' };
    expect(await code(good({ factors: many }))).toMatchObject({ status: 422 });
    expect(await code(good({ factors: { a: { value: 'x' } } }))).toMatchObject({ status: 422 });
  });

  it('rejects an empty body and more than 50 ideas', async () => {
    expect(await code(null)).toMatchObject({ status: 422 });
    expect(await code({ ideas: Array(51).fill(good()) })).toMatchObject({ status: 422, code: 'too_many_ideas' });
  });

  it('rejects a bad id and a score above 1', async () => {
    expect(await code(good({ id: 'nope' }))).toMatchObject({ status: 422 });
    expect(await code(good({ score: 1.5 }))).toMatchObject({ status: 422 });
  });
});
