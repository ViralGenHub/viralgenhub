import 'reflect-metadata';
import { HookService } from './hook.service';
import { validateHookItems } from '../../../dtos/hooks/hook.dto';

const good = (over: Record<string, any> = {}): any => ({
  externalId: 'h_001',
  formula: 'What if [familiar object] suddenly [impossible change]?',
  category: 'what_if',
  platform: 'youtube',
  ...over,
});

const bad = async (over: Record<string, any>) => {
  const r = await validateHookItems([good(over)]);
  return r.errors.length === 1 && r.valid.length === 0;
};

describe('hook item validation', () => {
  it('accepts a minimal and a full item', async () => {
    const r = await validateHookItems([
      good(),
      good({
        externalId: 'h_002',
        whyItWorks: 'curiosity gap',
        exampleUrl: 'https://example.com/v/1',
        exampleThumbnailUrl: 'https://example.com/t.jpg',
        exampleChannel: 'Example',
        bestOutlier: 12.4,
        timesSeen: 3,
        lastSeenAt: '2026-12-01T10:00:00Z',
      }),
    ]);
    expect(r.valid).toHaveLength(2);
    expect(r.errors).toEqual([]);
  });

  it('skips only the bad item and names it', async () => {
    const r = await validateHookItems([
      good(),
      good({ externalId: 'bad id!' }),
      good({ externalId: 'h_3' }),
    ]);
    expect(r.valid.map((v) => v.externalId)).toEqual(['h_001', 'h_3']);
    expect(r.errors).toHaveLength(1);
  });

  it.each([
    ['externalId chars', { externalId: 'a b' }],
    ['externalId empty', { externalId: '' }],
    ['externalId > 64', { externalId: 'a'.repeat(65) }],
    ['formula < 3', { formula: 'ab' }],
    ['formula > 160', { formula: 'x'.repeat(161) }],
    ['category uppercase', { category: 'What_If' }],
    ['category > 40', { category: 'a'.repeat(41) }],
    ['whyItWorks > 200', { whyItWorks: 'x'.repeat(201) }],
    ['platform > 30', { platform: 'x'.repeat(31) }],
    ['http url', { exampleUrl: 'http://example.com/a' }],
    ['javascript url', { exampleUrl: 'javascript:alert(1)' }],
    ['url > 500', { exampleUrl: 'https://e.com/' + 'a'.repeat(490) }],
    ['thumbnail http', { exampleThumbnailUrl: 'http://e.com/t.jpg' }],
    ['outlier < 0', { bestOutlier: -1 }],
    ['outlier > 100000', { bestOutlier: 100001 }],
    ['timesSeen 0', { timesSeen: 0 }],
    ['timesSeen > 100000', { timesSeen: 100001 }],
    ['timesSeen fraction', { timesSeen: 1.5 }],
    ['lastSeenAt not a date', { lastSeenAt: 'yesterday' }],
  ])('rejects %s', async (_n, over) => {
    expect(await bad(over)).toBe(true);
  });

  it('does not echo the offending value in the reason', async () => {
    const r = await validateHookItems([good({ exampleUrl: 'http://secret.example/x' })]);
    expect(JSON.stringify(r.errors)).not.toContain('secret.example');
  });

  it('skips a duplicate externalId inside one batch', async () => {
    const r = await validateHookItems([good(), good()]);
    expect(r.valid).toHaveLength(1);
    expect(r.errors[0].reason).toBe('duplicate_in_batch');
  });

  it('skips non-objects', async () => {
    const r = await validateHookItems([null, 'x', good()]);
    expect(r.valid).toHaveLength(1);
    expect(r.errors).toHaveLength(2);
  });
});

type Row = Record<string, any>;
const makeRepo = () => {
  const rows: Row[] = [];
  const repo: any = {
    rows,
    getByExternalId: async (org: string, ext: string) =>
      rows.find((r) => r.organizationId === org && r.externalId === ext) || null,
    create: async (d: Row) => {
      rows.push({ id: `h${rows.length + 1}`, saved: false, deletedAt: null, ...d });
      return { id: `h${rows.length}` };
    },
    updateFromEngine: async (org: string, id: string, d: Row) => {
      const r = rows.find((x) => x.id === id && x.organizationId === org);
      if (!r) return 0;
      Object.assign(r, d);
      return 1;
    },
    setSaved: async (org: string, id: string, saved: boolean) => {
      const r = rows.find((x) => x.id === id && x.organizationId === org && !x.deletedAt);
      if (!r) return 0;
      r.saved = saved;
      return 1;
    },
  };
  return repo;
};

describe('HookService upsert', () => {
  it('creates, then updates by (org, externalId) without changing saved', async () => {
    const repo = makeRepo();
    const svc = new HookService(repo);
    expect(await svc.upsertBatch('o1', [good()])).toEqual({
      upserted: 1,
      skipped: 0,
      errors: [],
    });
    await svc.setSaved('o1', 'h1', true);
    await svc.upsertBatch('o1', [good({ formula: 'New wording [here]', timesSeen: 4 })]);
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]).toMatchObject({
      formula: 'New wording [here]',
      timesSeen: 4,
      saved: true,
    });
  });

  it('never sends saved to the repository on update', async () => {
    const repo = makeRepo();
    const spy = jest.spyOn(repo, 'updateFromEngine');
    const svc = new HookService(repo);
    await svc.upsertBatch('o1', [good()]);
    await svc.upsertBatch('o1', [good()]);
    expect(spy.mock.calls[0][2]).not.toHaveProperty('saved');
  });

  it('revives a soft-deleted row and keeps saved', async () => {
    const repo = makeRepo();
    const svc = new HookService(repo);
    await svc.upsertBatch('o1', [good()]);
    repo.rows[0].saved = true;
    repo.rows[0].deletedAt = new Date();
    await svc.upsertBatch('o1', [good()]);
    expect(repo.rows[0].deletedAt).toBeNull();
    expect(repo.rows[0].saved).toBe(true);
  });

  it('keeps organisations apart', async () => {
    const repo = makeRepo();
    const svc = new HookService(repo);
    await svc.upsertBatch('o1', [good()]);
    await svc.upsertBatch('o2', [good()]);
    expect(repo.rows).toHaveLength(2);
    await expect(svc.setSaved('o2', 'h1', true)).rejects.toMatchObject({ status: 404 });
  });

  it('reports skipped items with the errors', async () => {
    const svc = new HookService(makeRepo());
    const r = await svc.upsertBatch('o1', [good(), good({ externalId: 'x y' })]);
    expect(r.upserted).toBe(1);
    expect(r.skipped).toBe(1);
    expect(r.errors).toHaveLength(1);
  });
});
