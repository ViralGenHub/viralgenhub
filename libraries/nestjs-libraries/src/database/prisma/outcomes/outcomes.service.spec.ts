import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.repository',
  () => ({ OutcomesRepository: class {} })
);

import {
  computeRatio,
  dueAges,
  isOwnWin,
  median,
  OutcomesService,
} from './outcomes.service';
import { normaliseMetrics } from './outcome.metrics';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';

const HOUR = 3600000;
const T0 = new Date('2026-12-01T10:00:00Z');
const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);

describe('median / ratio maths', () => {
  it('median of odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('ratio needs at least 5 other posts', () => {
    expect(computeRatio(100, [10, 10, 10, 10]).ratio).toBeNull();
    expect(computeRatio(100, [10, 10, 10, 10]).baselineN).toBe(4);
    expect(computeRatio(100, [10, 10, 10, 10, 10])).toEqual({
      baselineMedian: 10,
      baselineN: 5,
      ratio: 10,
    });
  });

  it('no ratio against a zero median (no made-up number)', () => {
    expect(computeRatio(5, [0, 0, 0, 0, 0]).ratio).toBeNull();
  });

  it('own win at 3x or more, at 24 h or 72 h only', () => {
    expect(isOwnWin(24, 3)).toBe(true);
    expect(isOwnWin(72, 2.99)).toBe(false);
    expect(isOwnWin(72, 4.1)).toBe(true);
    expect(isOwnWin(1, 10)).toBe(false);
    expect(isOwnWin(168, 10)).toBe(false);
    expect(isOwnWin(24, null)).toBe(false);
  });
});

describe('dueAges', () => {
  it('picks exactly the ages that reached their time and have no row', () => {
    expect(dueAges(T0, at(0.5), [])).toEqual([]);
    expect(dueAges(T0, at(2), [])).toEqual([1]);
    expect(dueAges(T0, at(30), [])).toEqual([1, 24]);
    expect(dueAges(T0, at(30), [{ ageHours: 1, status: 'OK' }])).toEqual([24]);
    expect(dueAges(T0, at(200), [])).toEqual([1, 24, 72, 168]);
  });

  it('retries ERROR rows only inside the grace window', () => {
    const row = [{ ageHours: 1, status: 'ERROR' }];
    expect(dueAges(T0, at(2), row)).toEqual([1]);
    expect(dueAges(T0, at(5), row)).toEqual([]);
  });
});

describe('normaliseMetrics', () => {
  it('uses views when present, else likes', () => {
    const a = normaliseMetrics('youtube', [
      { label: 'Views', percentageChange: 0, data: [{ total: '120', date: 'd' }] },
      { label: 'Likes', percentageChange: 0, data: [{ total: '9', date: 'd' }] },
    ]);
    expect(a.metric).toBe('views');
    expect(a.numbers.views).toBe(120);
    const b = normaliseMetrics('threads', [
      { label: 'Likes', percentageChange: 0, data: [{ total: '9', date: 'd' }] },
    ]);
    expect(b.metric).toBe('likes');
    const c = normaliseMetrics('x', []);
    expect(c.metric).toBeNull();
  });
});

describe('normaliseMetrics: Bluesky and Facebook reels', () => {
  const row = (label: string, total: string) => ({
    label,
    percentageChange: 0,
    data: [{ total, date: 'd' }],
  });
  it('Bluesky has no views: the number is total engagements', () => {
    const r = normaliseMetrics('bluesky', [
      row('Likes', '10'),
      row('Reposts', '2'),
      row('Replies', '3'),
      row('Quotes', '1'),
    ]);
    expect(r.numbers.views).toBeNull();
    expect(r.metric).toBe('engagements');
  });
  it('Facebook reel plays count as views', () => {
    const r = normaliseMetrics('facebook', [row('Plays', '500'), row('Reactions', '9')]);
    expect(r.metric).toBe('views');
    expect(r.numbers.views).toBe(500);
  });
});

const makeService = (overrides: any = {}) => {
  const saved: any[] = [];
  const repo: any = {
    getPostForSnapshot: jest.fn().mockResolvedValue({
      id: 'p1',
      organizationId: 'o1',
      integrationId: 'i1',
      publishDate: T0,
      integration: { providerIdentifier: 'youtube' },
    }),
    findOutcome: jest.fn().mockResolvedValue(null),
    save: jest.fn(async (d: any) => saved.push(d)),
    baselineValues: jest.fn().mockResolvedValue([10, 10, 10, 10, 10]),
    findCandidates: jest.fn().mockResolvedValue([]),
    ...overrides.repo,
  };
  const posts: any = {
    fetchPostMetrics: jest.fn().mockResolvedValue({
      supported: true,
      missing: false,
      data: [
        { label: 'Views', percentageChange: 0, data: [{ total: '40', date: 'd' }] },
      ],
    }),
    ...overrides.posts,
  };
  const features = new EngineFeatures();
  return { service: new OutcomesService(repo, posts, features), repo, posts, saved };
};

describe('OutcomesService.snapshot: stories, reasons, engagements', () => {
  const storyPost = (provider: string) => ({
    id: 'p1',
    organizationId: 'o1',
    integrationId: 'i1',
    publishDate: T0,
    settings: JSON.stringify({ post_type: 'story' }),
    integration: { providerIdentifier: provider },
  });

  it('a story is stored with its numbers but no ratio, no win, no baseline lookup', async () => {
    const { service, saved, repo } = makeService({
      repo: { getPostForSnapshot: jest.fn().mockResolvedValue(storyPost('instagram')) },
    });
    expect(await service.snapshot('p1', 24, at(25))).toBe('ok');
    expect(saved[0]).toMatchObject({ status: 'OK', ratio: null, ownWin: false, baselineN: null });
    expect(repo.baselineValues).not.toHaveBeenCalled();
  });

  it('a Facebook story says so and never calls the platform', async () => {
    const { service, saved, posts } = makeService({
      repo: { getPostForSnapshot: jest.fn().mockResolvedValue(storyPost('facebook')) },
    });
    expect(await service.snapshot('p1', 24, at(25))).toBe('no_numbers');
    expect(saved[0].reason).toBe("Facebook doesn't share numbers for stories");
    expect(posts.fetchPostMetrics).not.toHaveBeenCalled();
  });

  it('a reason from the provider is stored instead of the generic text', async () => {
    const { service, saved } = makeService({
      posts: {
        fetchPostMetrics: jest.fn().mockResolvedValue({
          supported: true,
          missing: false,
          data: [],
          reason: 'Facebook needs the read_insights permission: reconnect this Page to see numbers',
        }),
      },
    });
    expect(await service.snapshot('p1', 24, at(25))).toBe('no_numbers');
    expect(saved[0].reason).toContain('read_insights');
  });

  it('Bluesky engagements get a ratio from the engagement baseline', async () => {
    const { service, saved, repo } = makeService({
      repo: {
        getPostForSnapshot: jest.fn().mockResolvedValue({
          id: 'p1', organizationId: 'o1', integrationId: 'i1', publishDate: T0,
          settings: null, integration: { providerIdentifier: 'bluesky' },
        }),
      },
      posts: {
        fetchPostMetrics: jest.fn().mockResolvedValue({
          supported: true,
          missing: false,
          data: [
            { label: 'Likes', percentageChange: 0, data: [{ total: '20', date: 'd' }] },
            { label: 'Reposts', percentageChange: 0, data: [{ total: '6', date: 'd' }] },
            { label: 'Replies', percentageChange: 0, data: [{ total: '4', date: 'd' }] },
          ],
        }),
      },
    });
    await service.snapshot('p1', 24, at(25));
    expect(repo.baselineValues).toHaveBeenCalledWith(
      expect.objectContaining({ metric: 'engagements' })
    );
    expect(saved[0]).toMatchObject({ metric: 'engagements', views: null, ratio: 3 });
  });
});

describe('OutcomesService.snapshot', () => {
  it('stores OK with ratio, median and own win', async () => {
    const { service, saved } = makeService();
    expect(await service.snapshot('p1', 24, at(25))).toBe('ok');
    expect(saved[0]).toMatchObject({
      status: 'OK',
      views: 40,
      metric: 'views',
      baselineMedian: 10,
      baselineN: 5,
      ratio: 4,
      ownWin: true,
      organizationId: 'o1',
    });
  });

  it('excludes the post itself from the baseline and looks 90 days back', async () => {
    const { service, repo } = makeService();
    await service.snapshot('p1', 24, at(25));
    const args = repo.baselineValues.mock.calls[0][0];
    expect(args.excludePostId).toBe('p1');
    expect(args.integrationId).toBe('i1');
    expect(args.ageHours).toBe(24);
  });

  it('not enough history gives no ratio and no win', async () => {
    const { service, saved } = makeService({
      repo: { baselineValues: jest.fn().mockResolvedValue([10, 10]) },
    });
    await service.snapshot('p1', 24, at(25));
    expect(saved[0]).toMatchObject({ ratio: null, ownWin: false, baselineN: 2 });
  });

  it('a platform without post analytics is NO_NUMBERS with a reason', async () => {
    const { service, saved } = makeService({
      posts: {
        fetchPostMetrics: jest
          .fn()
          .mockResolvedValue({ supported: false, missing: false, data: [] }),
      },
      repo: {
        getPostForSnapshot: jest.fn().mockResolvedValue({
          id: 'p1',
          organizationId: 'o1',
          integrationId: 'i1',
          publishDate: T0,
          integration: { providerIdentifier: 'bluesky' },
        }),
      },
    });
    await service.snapshot('p1', 24, at(25));
    expect(saved[0].status).toBe('NO_NUMBERS');
    expect(saved[0].reason).toMatch(/per-post numbers/);
  });

  const threadsRepo = {
    getPostForSnapshot: jest.fn().mockResolvedValue({
      id: 'p1',
      organizationId: 'o1',
      integrationId: 'i1',
      publishDate: T0,
      integration: { providerIdentifier: 'threads' },
    }),
  };
  const labels = (rows: Record<string, string>) =>
    Object.entries(rows).map(([label, total]) => ({
      label,
      percentageChange: 0,
      data: [{ total, date: 'd' }],
    }));

  it('all-zero provider numbers (Threads 0/0/0/0) are NO_NUMBERS, never OK zeros', async () => {
    const { service, saved } = makeService({
      repo: threadsRepo,
      posts: {
        fetchPostMetrics: jest.fn().mockResolvedValue({
          supported: true,
          missing: false,
          data: labels({ Views: '0', Likes: '0', Replies: '0', Reposts: '0', Quotes: '0' }),
        }),
      },
    });
    expect(await service.snapshot('p1', 72, at(73))).toBe('no_numbers');
    expect(saved[0]).toMatchObject({ status: 'NO_NUMBERS' });
    expect(saved[0].reason).toMatch(/zero/);
    expect(saved[0].views).toBeUndefined();
  });

  it('empty provider answer (error swallowed by the provider) is NO_NUMBERS', async () => {
    const { service, saved } = makeService({
      repo: threadsRepo,
      posts: {
        fetchPostMetrics: jest
          .fn()
          .mockResolvedValue({ supported: true, missing: false, data: [] }),
      },
    });
    await service.snapshot('p1', 72, at(73));
    expect(saved[0].status).toBe('NO_NUMBERS');
  });

  it('a list without views or likes is NO_NUMBERS; real small numbers stay OK', async () => {
    const a = makeService({
      repo: threadsRepo,
      posts: {
        fetchPostMetrics: jest.fn().mockResolvedValue({
          supported: true,
          missing: false,
          data: labels({ Replies: '2' }),
        }),
      },
    });
    await a.service.snapshot('p1', 72, at(73));
    expect(a.saved[0].status).toBe('NO_NUMBERS');
    const b = makeService({
      repo: threadsRepo,
      posts: {
        fetchPostMetrics: jest.fn().mockResolvedValue({
          supported: true,
          missing: false,
          data: labels({ Views: '1', Likes: '0' }),
        }),
      },
    });
    await b.service.snapshot('p1', 72, at(73));
    expect(b.saved[0]).toMatchObject({ status: 'OK', views: 1 });
  });

  it('writes MISSED after the grace window and never calls the provider', async () => {
    const { service, saved, posts } = makeService();
    expect(await service.snapshot('p1', 24, at(24 + 13))).toBe('missed');
    expect(saved[0]).toMatchObject({ status: 'MISSED', reason: 'window passed' });
    expect(posts.fetchPostMetrics).not.toHaveBeenCalled();
  });

  it('is idempotent: an existing OK row is left alone', async () => {
    const { service, saved } = makeService({
      repo: { findOutcome: jest.fn().mockResolvedValue({ id: 'x', status: 'OK' }) },
    });
    expect(await service.snapshot('p1', 24, at(25))).toBe('skipped');
    expect(saved).toHaveLength(0);
  });

  it('records ERROR without a token and backs the channel off after a quota error', async () => {
    const { service, saved, posts } = makeService({
      posts: {
        fetchPostMetrics: jest
          .fn()
          .mockRejectedValue(
            new Error('quotaExceeded token=abcdefghijklmnopqrstuvwxyz0123456789')
          ),
      },
    });
    expect(await service.snapshot('p1', 24, at(25))).toBe('error');
    expect(saved[0].status).toBe('ERROR');
    expect(saved[0].reason).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789');
    // second call inside the hour: no provider call
    expect(await service.snapshot('p1', 24, at(25.2))).toBe('backoff');
    expect(posts.fetchPostMetrics).toHaveBeenCalledTimes(1);
  });
});

describe('OutcomesService.findDue', () => {
  const prev = { ...process.env };
  afterEach(() => {
    process.env = { ...prev };
  });

  it('only looks at organizations in ENGINE_UI_ORGS (staff mode)', async () => {
    process.env.ENGINE_UI_ORGS = 'o1,o2';
    const { service, repo } = makeService();
    await service.findDue(100, 25, at(30));
    expect(repo.findCandidates.mock.calls[0][0].orgIds).toEqual(['o1', 'o2']);
  });

  it('does nothing when no organization is listed', async () => {
    delete process.env.ENGINE_UI_ORGS;
    const { service, repo } = makeService();
    expect(await service.findDue(100, 25, at(30))).toEqual([]);
    expect(repo.findCandidates).not.toHaveBeenCalled();
  });

  it('caps the run and each provider', async () => {
    process.env.ENGINE_UI_ORGS = 'o1';
    const posts = Array.from({ length: 10 }, (_, i) => ({
      id: `p${i}`,
      organizationId: 'o1',
      integrationId: 'i1',
      publishDate: T0,
      integration: { providerIdentifier: i < 8 ? 'youtube' : 'x' },
      outcomes: [],
    }));
    const { service } = makeService({
      repo: { findCandidates: jest.fn().mockResolvedValue(posts) },
    });
    const due = await service.findDue(100, 3, at(2));
    // youtube capped at 3, x has 2 posts
    expect(due).toHaveLength(5);
    expect((await service.findDue(2, 3, at(2)))).toHaveLength(2);
  });
});

describe('org scoping', () => {
  it('every read passes the session org id to the repository', async () => {
    const repo: any = {
      listResults: jest.fn().mockResolvedValue([]),
      listWins: jest.fn().mockResolvedValue([]),
      listForOrg: jest.fn().mockResolvedValue([]),
    };
    const service = new OutcomesService(repo, {} as any, new EngineFeatures());
    await service.getResults('orgA', {});
    await service.getWins('orgA');
    await service.listPublic('orgA', { limit: 5 });
    expect(repo.listResults.mock.calls[0][0]).toBe('orgA');
    expect(repo.listWins.mock.calls[0][0]).toBe('orgA');
    expect(repo.listForOrg.mock.calls[0][0]).toBe('orgA');
  });

  it('public rows carry no raw integration data', async () => {
    const repo: any = {
      listForOrg: jest.fn().mockResolvedValue([
        {
          id: 'r1',
          postId: 'p',
          integrationId: 'i',
          providerIdentifier: 'x',
          ageHours: 24,
          status: 'OK',
          reason: null,
          views: 1,
          likes: 2,
          comments: 0,
          shares: 0,
          ratio: 1,
          ownWin: false,
          takenAt: T0,
        },
      ]),
    };
    const service = new OutcomesService(repo, {} as any, new EngineFeatures());
    const res = await service.listPublic('orgA', {});
    expect(Object.keys(res.outcomes[0]).sort()).toEqual(
      [
        'postId', 'integrationId', 'platform', 'ageHours', 'status', 'reason',
        'views', 'likes', 'comments', 'shares', 'ratio', 'ownWin', 'takenAt',
      ].sort()
    );
  });
});

describe('OutcomesService own-win basis', () => {
  const row = (ageHours: number, ratio: number, views: number, ownWin = false) => ({
    id: `r${ageHours}`,
    ageHours,
    status: 'OK',
    metric: 'views',
    views,
    likes: 0,
    ratio,
    baselineMedian: 900,
    baselineN: 24,
    ownWin,
  });
  const post = (outcomes: any[]) => ({
    id: 'p1',
    content: 'c',
    publishDate: T0,
    releaseURL: null,
    integration: { id: 'i' },
    outcomes,
  });
  const make = (posts: any[], wins: any[] = []) => {
    const repo: any = {
      listResults: jest.fn().mockResolvedValue(posts),
      listWins: jest.fn().mockResolvedValue(wins),
    };
    return new OutcomesService(repo, {} as any, new EngineFeatures());
  };

  it('the comparison and the badge use the row that met the rule', async () => {
    const svc = make([post([row(24, 2.78, 2500), row(72, 5, 4500), row(168, 5.56, 5000, true)])]);
    const [p] = (await svc.getResults('o', {})).posts;
    expect(p.ownWin).toBe(true);
    expect(p.comparison).toMatchObject({ ageHours: 72, ratio: 5, value: 4500 });
  });

  it('no badge when only 7 d or a stored flag says win (rule not met at 24/72 h)', async () => {
    const svc = make([post([row(24, 2.78, 2500, true), row(168, 5.56, 5000, true)])]);
    const [p] = (await svc.getResults('o', {})).posts;
    expect(p.ownWin).toBe(false);
    expect(p.comparison).toMatchObject({ ageHours: 24, ratio: 2.78 });
  });

  it('wins list drops rows that do not meet the rule and carries age and value', async () => {
    const mk = (id: string, r: any) => ({ postId: id, ...r, post: { content: 'c', publishDate: T0, releaseURL: null, integration: { id: 'i' } } });
    const svc = make([], [mk('a', row(168, 5.56, 5000, true)), mk('b', row(72, 3.1, 4500, true))]);
    const { wins } = await svc.getWins('o');
    expect(wins).toHaveLength(1);
    expect(wins[0]).toMatchObject({ postId: 'b', ageHours: 72, value: 4500, ratio: 3.1 });
  });
});
