import { audienceFit, FitPost } from './audience.fit';
import { AudienceFitService } from './audience.fit.service';
import { dueAges } from './outcomes.service';
import { fakeTable, repo } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.test.fakes';

jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));

const posts = (tag: string, values: number[], integrationId = 'i', metric = 'views'): FitPost[] =>
  values.map((value, i) => ({ postId: `${tag}${i}`, integrationId, metric, value, tags: [tag] }));

describe('audience fit', () => {
  it('uses the channel median, so one hit does not make an idea', () => {
    const report = audienceFit(
      [...posts('space', [200, 200, 200, 200, 200]), ...posts('moons', [50, 50, 50, 50, 9000])],
      ['space', 'moons', 'rings'],
      20
    );
    expect(report.ideas.find((i) => i.tag === 'space')).toMatchObject({ verdict: 'proven', posts: 5 });
    expect(report.ideas.find((i) => i.tag === 'moons')).toMatchObject({ verdict: 'below' });
    expect(report.ideas.find((i) => i.tag === 'rings')).toMatchObject({ verdict: 'too_few', median: null });
    expect(report.mix).toMatchObject({ proven: 12, variations: 5, fresh: 3, provenIdeas: ['space'], newIdeas: ['rings'] });
  });

  it('judges nothing from fewer than five posts and never mixes channels or metrics', () => {
    const report = audienceFit(
      [...posts('a', [1, 2, 3, 4]), ...posts('b', [1000, 1000], 'other', 'likes')],
      [],
      10
    );
    expect(report.measuredPosts).toBe(0);
    expect(report.mix).toBeNull();
  });

  it('adds a 48 hour snapshot only where asked', () => {
    const published = new Date(Date.now() - 50 * 3600000);
    expect(dueAges(published, new Date(), [])).toEqual([1, 24]);
    expect(dueAges(published, new Date(), [], [1, 24, 48, 72])).toEqual([1, 24, 48]);
  });

  it('tags only our own post with our own tags', async () => {
    const post = fakeTable([{ id: 'p1', organizationId: 'o1', deletedAt: null }, { id: 'p2', organizationId: 'o2', deletedAt: null }]);
    const tags = fakeTable([{ id: 't1', orgId: 'o1', deletedAt: null }, { id: 't2', orgId: 'o2', deletedAt: null }]);
    const links = fakeTable();
    const service = new AudienceFitService(
      repo('post', post),
      repo('tags', tags),
      repo('tagsPosts', links),
      repo('postOutcome', fakeTable())
    );
    await expect(service.setTags('o1', 'p2', ['t1'])).rejects.toMatchObject({ status: 404 });
    await expect(service.setTags('o1', 'p1', ['t2'])).rejects.toMatchObject({ status: 404 });
    await service.setTags('o1', 'p1', ['t1', 't1']);
    expect(links.rows).toHaveLength(1);
  });
});
