jest.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({
  PrismaRepository: class {},
}));

import { IdeaRepository } from './idea.repository';

const build = () => {
  const idea = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
  };
  const none = {} as any;
  return {
    idea,
    repo: new IdeaRepository({ model: { idea } } as any, none, none, none),
  };
};

describe('IdeaRepository scoping', () => {
  it('keeps the single list to one workspace, without returning its id', async () => {
    const { repo, idea } = build();
    await repo.list('a', { limit: 5, status: 'new' });
    const args = idea.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      organizationId: 'a',
      deletedAt: null,
      status: 'NEW',
    });
    expect(args.select.organizationId).toBeUndefined();
  });

  it('reads several workspaces in one query with the same order and paging', async () => {
    const { repo, idea } = build();
    await repo.list('a', { limit: 5, cursor: 'c' });
    await repo.listAcross(['a', 'b'], { limit: 5, cursor: 'c' });
    const [one, many] = idea.findMany.mock.calls.map((c) => c[0]);
    expect(many.where).toEqual({
      organizationId: { in: ['a', 'b'] },
      deletedAt: null,
    });
    expect(many.select.organizationId).toBe(true);
    expect([many.orderBy, many.take, many.cursor, many.skip]).toEqual([
      one.orderBy,
      one.take,
      one.cursor,
      one.skip,
    ]);
  });

  it('looks a cursor up only inside the scope', async () => {
    const { repo, idea } = build();
    expect(await repo.isInOrgs(['a'], 'x')).toBe(false);
    expect(idea.findFirst.mock.calls[0][0].where).toEqual({
      id: 'x',
      organizationId: { in: ['a'] },
    });
  });
});
