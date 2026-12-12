import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.repository',
  () => ({ OutcomesRepository: class {} })
);

import { FollowupsService } from './followups.service';

const winner = {
  id: 'p1',
  content: 'How big is a black hole?\nSecond line',
  image: '[{"id":"m1","path":"/a.png"}]',
  settings: '{"__type":"youtube","title":"t"}',
  state: 'PUBLISHED',
  publishDate: new Date('2026-12-01T10:00:00Z'),
  releaseURL: 'https://example.test/v/1',
  group: 'g1',
  integration: {
    id: 'i1',
    name: 'Example Channel',
    picture: null,
    providerIdentifier: 'youtube',
    customerId: 'c1',
  },
};

const make = (over: any = {}) => {
  const repo: any = {
    getPostForFollowup: jest.fn().mockResolvedValue(winner),
    postsWithTag: jest.fn().mockResolvedValue([]),
    postsInGroup: jest.fn().mockResolvedValue([{ integrationId: 'i1' }]),
    siblingChannels: jest.fn().mockResolvedValue([
      { id: 'i2', name: 'B', providerIdentifier: 'tiktok', customerId: 'c1', picture: null },
      { id: 'i3', name: 'C', providerIdentifier: 'x', customerId: 'c1', picture: null },
    ]),
    findTagByName: jest.fn().mockResolvedValue({ id: 't', name: 'x' }),
    ...over.repo,
  };
  const posts: any = {
    createPost: jest.fn(async (_o: string, body: any) =>
      body.posts.map((p: any) => ({ postId: `d-${p.integration.id}`, integration: p.integration.id }))
    ),
    createTag: jest.fn().mockResolvedValue({}),
    ...over.posts,
  };
  return { service: new FollowupsService(repo, posts), repo, posts };
};

const bodies = (posts: any) => posts.createPost.mock.calls.map((c: any) => c[1]);

describe('FollowupsService', () => {
  it.each(['plug_reply', 'cross_post', 'sequel_idea', 'repeat'] as const)(
    '%s only creates drafts: never schedule/now, never an interval',
    async (kind) => {
      const { service, posts } = make();
      await service.create('o1', 'p1', { kind, days: 30 });
      expect(posts.createPost).toHaveBeenCalled();
      for (const b of bodies(posts)) {
        expect(b.type).toBe('draft');
        for (const p of b.posts) {
          expect(p.type).toBe('draft');
        }
        expect(JSON.stringify(b)).not.toMatch(/intervalInDays|"inter"/);
      }
    }
  );

  it('scopes the winner lookup to the session org and 404s for others', async () => {
    const { service, repo } = make({
      repo: { getPostForFollowup: jest.fn().mockResolvedValue(null) },
    });
    await expect(service.create('o2', 'p1', { kind: 'repeat', days: 7 })).rejects.toThrow();
    expect(repo.getPostForFollowup).toHaveBeenCalledWith('o2', 'p1');
  });

  it('plug reply is draft text only, no Plugs row, same channel', async () => {
    const { service, posts } = make();
    const res = await service.create('o1', 'p1', { kind: 'plug_reply' });
    const [b] = bodies(posts);
    expect(b.posts[0].integration.id).toBe('i1');
    expect(b.posts[0].value[0].content).toBe('More on this: https://example.test/v/1');
    expect(res.created).toHaveLength(1);
  });

  it('cross post targets sibling channels except ones already in the group', async () => {
    const { service, posts } = make();
    const res = await service.create('o1', 'p1', { kind: 'cross_post' });
    expect(res.created.map((c) => c.integrationId)).toEqual(['i2', 'i3']);
    expect(bodies(posts)[0].posts[0].settings.__type).toBe('tiktok');
  });

  it('cross post skips channels that already have the post', async () => {
    const { service } = make({
      repo: { postsWithTag: jest.fn().mockResolvedValue([{ integrationId: 'i2' }]) },
    });
    const res = await service.create('o1', 'p1', { kind: 'cross_post' });
    expect(res.created.map((c) => c.integrationId)).toEqual(['i3']);
    expect(res.skipped[0]).toMatchObject({ integrationId: 'i2' });
  });

  it('a second click answers already created and creates nothing', async () => {
    const { service, posts } = make({
      repo: { postsWithTag: jest.fn().mockResolvedValue([{ integrationId: 'i1' }]) },
    });
    const res = await service.create('o1', 'p1', { kind: 'repeat', days: 7 });
    expect(res.alreadyCreated).toBe(true);
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('repeat is dated publish + days and requires days', async () => {
    const { service, posts } = make();
    await service.create('o1', 'p1', { kind: 'repeat', days: 7 });
    expect(bodies(posts)[0].date).toBe('2026-12-08T10:00:00.000Z');
    await expect(service.create('o1', 'p1', { kind: 'repeat' })).rejects.toThrow();
  });

  it('sequel is a "Part 2" starter built from the first line', async () => {
    const { service, posts } = make();
    await service.create('o1', 'p1', { kind: 'sequel_idea' });
    expect(bodies(posts)[0].posts[0].value[0].content).toBe('Part 2: How big is a black hole?');
  });
});
