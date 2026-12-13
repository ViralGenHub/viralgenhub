jest.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({
  PrismaRepository: class {},
}));

import { OverviewRepository } from './overview.repository';

const gb = (rows: any[] = []) => ({ groupBy: jest.fn().mockResolvedValue(rows) });

describe('OverviewRepository ideas and own wins', () => {
  const now = new Date('2026-12-13T12:00:00Z');
  const build = (ideaRows: any[], winRows: any[]) => {
    const idea = { idea: gb(ideaRows) };
    const outcome = { postOutcome: gb(winRows) };
    const repo = new OverviewRepository(
      { model: { integration: gb() } } as any,
      { model: { post: gb() } } as any,
      { model: idea } as any,
      { model: outcome } as any
    );
    return { repo, idea, outcome };
  };

  it('counts NEW, not-deleted, not-expired ideas per org', async () => {
    const { repo, idea } = build([{ organizationId: 'a', _count: { _all: 6 } }], []);
    const c = await repo.getCounts(['a', 'b'], now);
    expect(c.newIdeas.get('a')).toBe(6);
    expect(c.newIdeas.get('b')).toBeUndefined();
    const where = idea.idea.groupBy.mock.calls[0][0].where;
    expect(where).toMatchObject({
      organizationId: { in: ['a', 'b'] },
      status: 'NEW',
      deletedAt: null,
    });
    expect(where.OR).toEqual([{ expiresAt: null }, { expiresAt: { gt: now } }]);
  });

  it('counts distinct winning posts in the last 7 days per org', async () => {
    const { repo, outcome } = build([], [
      { organizationId: 'a', postId: 'p1' },
      { organizationId: 'a', postId: 'p2' },
      { organizationId: 'b', postId: 'p3' },
    ]);
    const c = await repo.getCounts(['a', 'b'], now);
    expect(c.ownWins7d.get('a')).toBe(2);
    expect(c.ownWins7d.get('b')).toBe(1);
    const call = outcome.postOutcome.groupBy.mock.calls[0][0];
    expect(call.where.ownWin).toBe(true);
    expect(call.where.takenAt.gte.toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(call.where.organizationId).toEqual({ in: ['a', 'b'] });
  });
});
