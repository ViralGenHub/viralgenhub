import 'reflect-metadata';
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/posts/posts.service',
  () => ({ PostsService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/sets/sets.service', () => ({
  SetsService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/signatures/signature.service',
  () => ({ SignatureService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/ideas/idea.repository',
  () => ({ IdeaRepository: class {} })
);

// NX behaves like Redis, so a second approval is refused while one runs
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => {
  const keys = new Set<string>();
  return {
    ioRedis: {
      set: async (k: string) => (keys.has(k) ? null : (keys.add(k), 'OK')),
      del: async (k: string) => keys.delete(k),
    },
  };
});

import { IdeaService } from './idea.service';

type Row = Record<string, any>;

// In-memory stand-in for IdeaRepository that applies the same organisation
// scoping the Prisma queries do, so a leak in the service shows up here.
const makeRepo = () => {
  const ideas: Row[] = [];
  const integrations: Row[] = [];
  const posts: Row[] = [];
  const repo: any = {
    ideas,
    integrations,
    posts,
    getById: async (org: string, id: string) =>
      ideas.find(
        (i) => i.id === id && i.organizationId === org && !i.deletedAt
      ) || null,
    getByExternalId: async (org: string, ext: string) =>
      ideas.find((i) => i.organizationId === org && i.externalId === ext) ||
      null,
    create: async (d: Row) => {
      const row = { id: `i${ideas.length + 1}`, deletedAt: null, ...d };
      ideas.push(row);
      return row;
    },
    update: async (org: string, id: string, d: Row, includeDeleted = false) => {
      const row = ideas.find((i) => i.id === id && i.organizationId === org);
      if (!row || (row.deletedAt && !includeDeleted)) return 0;
      Object.assign(row, d);
      return 1;
    },
    list: async (org: string, f: any) => {
      const all = ideas.filter((i) => i.organizationId === org && !i.deletedAt);
      const from = f.cursor ? all.findIndex((i) => i.id === f.cursor) + 1 : 0;
      return all.slice(from, from + f.limit);
    },
    listForSync: async (org: string) =>
      ideas.filter(
        (i) =>
          i.organizationId === org && ['APPROVED', 'MADE'].includes(i.status)
      ),
    listStaleYoutube: async (before: Date, afterId: string, take: number) =>
      ideas
        .filter(
          (i) =>
            i.id > afterId &&
            i.sourcePlatform === 'youtube' &&
            i.lastSyncedAt < before &&
            !i.externalId.startsWith('followup:') &&
            ((!i.deletedAt && ['NEW', 'DROPPED'].includes(i.status)) ||
              i.sourceUrl ||
              i.sourceHook ||
              i.score != null)
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, take)
        .map((i) => ({ ...i })),
    purgeRow: async (r: Row, before: Date, d: Row) => {
      const row = ideas.find(
        (i) => i.id === r.id && i.status === r.status && i.lastSyncedAt < before
      );
      if (!row) return 0;
      Object.assign(row, d);
      return 1;
    },
    hasPostsInGroup: async (org: string, group: string) =>
      posts.find((p) => p.organizationId === org && p.group === group) || null,
    findCustomerByName: async () => null,
    getCustomer: async () => ({ id: 'c1', name: 'Example Brand' }),
    findIntegrations: async (org: string, f: any) =>
      integrations.filter(
        (i) =>
          i.organizationId === org &&
          (!f.ids || f.ids.includes(i.id)) &&
          (!f.customerId || i.customerId === f.customerId)
      ),
    postsWithTag: async (org: string, tag: string) =>
      posts.filter((p) => p.organizationId === org && p.tag === tag),
    postsInGroups: async (orgs: string[], groups: string[]) =>
      posts.filter(
        (p) => orgs.includes(p.organizationId) && groups.includes(p.group)
      ),
    postGroup: async () => ({ group: 'g1' }),
  };
  return repo;
};

const contract = (over: Record<string, any> = {}): any => ({
  contract_version: 1,
  id: 'oe_example_youtube_0123456789',
  brand: 'Example Brand',
  created: '2026-12-01T10:00:00Z',
  source: {
    platform: 'youtube',
    url: 'https://example.com/v/1',
    channel: 'Example Channel',
    outlier_score: 5.2,
    published: '2026-12-01T09:00:00Z',
  },
  why: ['beat its channel'],
  score: 0.78,
  factors: null,
  expires_at: null,
  target_platforms: [
    { platform: 'tiktok', transfer_prob: 0.68, n: 41, note: '' },
  ],
  format_class: 'short_loop',
  blueprint_ref: null,
  topic: 'Example topic',
  claim: 'Example claim',
  status: 'new',
  provenance: { engine: 'example', generated_at: '2026-12-01T10:00:00Z', inputs: [] },
  ...over,
});

const make = () => {
  const repo = makeRepo();
  const createPost = jest.fn().mockResolvedValue([{ postId: 'p1', integration: 'ch1' }]);
  const posts: any = {
    createPost,
    deletePost: jest.fn().mockResolvedValue(undefined),
    getTags: jest.fn().mockResolvedValue([]),
    createTag: jest
      .fn()
      .mockImplementation(async (_o: string, b: any) => ({ id: `t-${b.name}`, ...b })),
  };
  const sets: any = {
    getSets: jest.fn().mockResolvedValue([
      {
        name: 'Example Brand',
        content: JSON.stringify({
          posts: [{ integration: { id: 'ch1' }, settings: { __type: 'tiktok', privacy_level: 'SELF_ONLY' } }],
        }),
      },
    ]),
  };
  const signatures: any = {
    getDefaultSignature: jest
      .fn()
      .mockResolvedValue({ content: '<p>-- Example Brand</p>' }),
  };
  const service = new IdeaService(repo, posts, sets, signatures);
  repo.integrations.push(
    { id: 'ch1', organizationId: 'orgA', providerIdentifier: 'tiktok', customerId: 'c1', name: 'TT' },
    { id: 'chB', organizationId: 'orgB', providerIdentifier: 'tiktok', customerId: null, name: 'Other' }
  );
  return { repo, service, createPost, posts };
};

const seedIdea = (repo: any, over: Row = {}) => {
  const row = {
    id: 'i1',
    organizationId: 'orgA',
    customerId: 'c1',
    externalId: 'oe_example_youtube_0123456789',
    status: 'NEW',
    topic: 'Example topic',
    claim: 'Example claim',
    formatClass: 'short_loop',
    expiresAt: null,
    deletedAt: null,
    targetPlatforms: [{ platform: 'tiktok', transferProb: 0.68, n: 41, note: '' }],
    ...over,
  };
  repo.ideas.push(row);
  return row;
};

describe('IdeaService org scoping', () => {
  it('never returns, changes or approves another org\'s idea', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { id: 'iB', organizationId: 'orgB' });
    await expect(service.get('orgA', 'iB')).rejects.toMatchObject({ status: 404 });
    await expect(
      service.updateStatus('orgA', 'iB', { status: 'dropped' })
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.approve('orgA', { id: 'u1' }, 'iB', {})
    ).rejects.toMatchObject({ status: 404 });
    await expect(service.feedback('orgA', 'iB', 'more')).rejects.toBeDefined();
    expect(createPost).not.toHaveBeenCalled();
    expect(repo.ideas[0].status).toBe('NEW');
    const { ideas } = await service.list('orgA', {} as any);
    expect(ideas).toHaveLength(0);
  });

  it('rejects a channel that belongs to another org', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo);
    await expect(
      service.approve('orgA', { id: 'u1' }, 'i1', { integrationIds: ['chB'] })
    ).rejects.toMatchObject({ response: { code: 'invalid_channel' } });
    expect(createPost).not.toHaveBeenCalled();
  });

  it('upsert in one org does not touch the same external id in another', async () => {
    const { repo, service } = make();
    await service.upsertContract('orgA', contract());
    const r = await service.upsertContract('orgB', contract());
    expect(r.action).toBe('created');
    expect(repo.ideas.map((i: Row) => i.organizationId).sort()).toEqual(['orgA', 'orgB']);
  });
});

describe('IdeaService.approve', () => {
  it('creates a draft only, with tags, Set settings and the default Signature', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo);
    const res = await service.approve('orgA', { id: 'u1' }, 'i1', {});
    expect(createPost).toHaveBeenCalledTimes(1);
    const [orgId, body, method] = createPost.mock.calls[0];
    expect(orgId).toBe('orgA');
    expect(body.type).toBe('draft');
    expect(method).toBe('WEB');
    expect(body.tags.map((t: any) => t.label)).toEqual([
      'idea:oe_example_youtube_0123456789',
      'format:short_loop',
    ]);
    expect(body.posts).toHaveLength(1);
    expect(body.posts[0].integration.id).toBe('ch1');
    expect(body.posts[0].settings).toMatchObject({
      __type: 'tiktok',
      privacy_level: 'SELF_ONLY',
    });
    expect(body.posts[0].value[0].content).toContain('Example claim');
    expect(body.posts[0].value[0].content).toContain('-- Example Brand');
    expect(repo.ideas[0]).toMatchObject({
      status: 'APPROVED',
      approvedByType: 'user',
      approvedByUserId: 'u1',
      draftGroup: 'g1',
    });
    expect(res).toMatchObject({ ideaId: 'i1', group: 'g1', postIds: ['p1'] });
  });

  it('never calls createPost with any type other than draft (even when forced)', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { expiresAt: new Date('2020-01-01') });
    await service.approve('orgA', { id: 'u1' }, 'i1', { force: true, publishDate: '2026-12-20T10:00:00Z' } as any);
    for (const call of createPost.mock.calls) {
      expect(call[1].type).toBe('draft');
    }
  });

  it('leaves the idea NEW when createPost throws', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo);
    createPost.mockRejectedValueOnce(new Error('boom'));
    await expect(service.approve('orgA', { id: 'u1' }, 'i1', {})).rejects.toMatchObject({
      response: { code: 'draft_creation_failed' },
    });
    expect(repo.ideas[0].status).toBe('NEW');
    expect(repo.ideas[0].draftGroup).toBeUndefined();
  });

  it('needs force for an expired idea (409 idea_expired)', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { expiresAt: new Date('2020-01-01') });
    await expect(service.approve('orgA', { id: 'u1' }, 'i1', {})).rejects.toMatchObject({
      response: { code: 'idea_expired' },
    });
    expect(createPost).not.toHaveBeenCalled();
  });

  it('answers no_matching_channels when nothing fits, and skips unknown platforms', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { targetPlatforms: [{ platform: 'mastodon', n: 3 }] });
    await expect(service.approve('orgA', { id: 'u1' }, 'i1', {})).rejects.toMatchObject({
      response: { code: 'no_matching_channels' },
    });
    expect(createPost).not.toHaveBeenCalled();
  });

  it('repeat approve of an already drafted idea creates nothing and returns the group', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { status: 'APPROVED', draftGroup: 'gX' });
    repo.posts.push({ organizationId: 'orgA', group: 'gX' });
    const res: any = await service.approve('orgA', { id: 'u1' }, 'i1', {});
    expect(createPost).not.toHaveBeenCalled();
    expect(res).toMatchObject({ group: 'gX', postIds: [], existing: true });
  });

  it('rolls back drafts already created when a later channel fails; idea stays NEW', async () => {
    const { repo, service, createPost, posts } = make();
    seedIdea(repo);
    repo.integrations.push({
      id: 'ch2', organizationId: 'orgA', providerIdentifier: 'tiktok', customerId: 'c1', name: 'TT2',
    });
    let n = 0;
    repo.postGroup = async (_o: string, postId: string) => ({ group: `g-${postId}` });
    createPost.mockImplementation(async () => {
      n++;
      if (n === 2) throw new Error('boom');
      return [{ postId: 'p1', integration: 'ch1' }];
    });
    await expect(service.approve('orgA', { id: 'u1' }, 'i1', {})).rejects.toMatchObject({
      response: { code: 'draft_creation_failed' },
    });
    expect(posts.deletePost).toHaveBeenCalledTimes(1);
    expect(posts.deletePost).toHaveBeenCalledWith('orgA', 'g-p1');
    expect(repo.ideas[0].status).toBe('NEW');
    expect(repo.ideas[0].draftGroup).toBeUndefined();
  });

  it('makes a new draft, still a draft, when the old one was deleted', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { status: 'APPROVED', draftGroup: 'gone' });
    const res: any = await service.approve('orgA', { id: 'u1' }, 'i1', {});
    expect(createPost).toHaveBeenCalledTimes(1);
    expect(createPost.mock.calls[0][1].type).toBe('draft');
    expect(res).toMatchObject({ group: 'g1', platforms: ['tiktok'] });
    expect(res.existing).toBeUndefined();
    expect(repo.ideas[0].draftGroup).toBe('g1');
  });

  it('hands back another channel\'s draft when only the first one was deleted', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { status: 'APPROVED', draftGroup: 'gone' });
    repo.posts.push({
      organizationId: 'orgA',
      tag: 'idea:oe_example_youtube_0123456789',
      group: 'g2',
      integrationId: 'ch1',
    });
    const res: any = await service.approve('orgA', { id: 'u1' }, 'i1', {});
    expect(createPost).not.toHaveBeenCalled();
    expect(res).toMatchObject({ group: 'g2', existing: true });
    expect(repo.ideas[0].draftGroup).toBe('g2');
  });

  it('two approvals at once make one draft', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo);
    const [a, b] = await Promise.allSettled([
      service.approve('orgA', { id: 'u1' }, 'i1', {}),
      service.approve('orgA', { id: 'u1' }, 'i1', {}),
    ]);
    expect(createPost).toHaveBeenCalledTimes(1);
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected']);
    // the lock is released afterwards
    repo.posts.push({ organizationId: 'orgA', group: 'g1' });
    await expect(service.approve('orgA', { id: 'u1' }, 'i1', {})).resolves.toMatchObject({
      existing: true,
    });
  });

  it('refuses to approve a dropped idea', async () => {
    const { repo, service } = make();
    seedIdea(repo, { status: 'DROPPED' });
    await expect(service.approve('orgA', { id: 'u1' }, 'i1', {})).rejects.toMatchObject({
      response: { code: 'invalid_status' },
    });
  });
});

describe('IdeaService v1.1 and starter text', () => {
  it('stores the full analysis when sent and leaves it empty otherwise', async () => {
    const { repo, service } = make();
    const analysis = {
      hook_formula: 'What if [thing] suddenly [changed]?',
      belief: 'Eclipses are rare and hard to picture',
      reality: 'It is a simple alignment',
      why_it_works: 'A playful opening, then a clear visual',
      visual_hook: 'Crash zoom into a planet',
      sections: [{ name: 'hook', start_s: 0, end_s: 4, purpose: 'Open playfully' }],
    };
    await service.upsertContract('orgA', contract({ contract_version: '1.1', analysis }));
    expect(repo.ideas[0]).toMatchObject({ analysis });
    await service.upsertContract('orgA', contract({ id: 'oe_example_youtube_0123456788' }));
    expect(repo.ideas[1].analysis).toBeDefined();
  });

  it('stores sound and the new source fields; v1 leaves them empty', async () => {
    const { repo, service } = make();
    await service.upsertContract(
      'orgA',
      contract({
        contract_version: '1.1',
        sound: { summary: 'Calm voice' },
        source: {
          ...contract().source,
          thumbnail_url: 'https://i.ytimg.com/vi/a/b.jpg',
          embed_url: 'https://www.youtube.com/embed/a',
          hook: 'Their title',
        },
      })
    );
    expect(repo.ideas[0]).toMatchObject({
      contractVersion: 2,
      sound: { summary: 'Calm voice' },
      sourceThumbnailUrl: 'https://i.ytimg.com/vi/a/b.jpg',
      sourceEmbedUrl: 'https://www.youtube.com/embed/a',
      sourceHook: 'Their title',
    });
    await service.upsertContract('orgA', contract({ id: 'oe_example_youtube_0123456788' }));
    expect(repo.ideas[1].sourceEmbedUrl).toBeNull();
    expect(repo.ideas[1].sourceHook).toBeNull();
  });

  it('approve never puts the source hook in the draft: claim equal to hook gets a neutral starter', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { claim: 'Their  Own title', sourceHook: 'their own title' });
    await service.approve('orgA', { id: 'u1' }, 'i1', {});
    const content = createPost.mock.calls[0][1].posts[0].value[0].content;
    expect(content).toContain('Write our angle on: Example topic');
    expect(content.toLowerCase()).not.toContain('their own title');
  });

  it('approve still uses our own claim when it differs from the hook', async () => {
    const { repo, service, createPost } = make();
    seedIdea(repo, { sourceHook: 'Their title' });
    await service.approve('orgA', { id: 'u1' }, 'i1', {});
    const content = createPost.mock.calls[0][1].posts[0].value[0].content;
    expect(content).toContain('Example claim');
    expect(content).not.toContain('Their title');
  });
});

describe('IdeaService.upsertContract', () => {
  it('is idempotent: the same payload twice leaves one row', async () => {
    const { repo, service } = make();
    expect((await service.upsertContract('orgA', contract())).action).toBe('created');
    expect((await service.upsertContract('orgA', contract())).action).toBe('updated');
    expect(repo.ideas).toHaveLength(1);
  });

  it('creates as NEW even when the contract says approved, and stores odds with n', async () => {
    const { repo, service } = make();
    await service.upsertContract('orgA', contract({ status: 'approved' }));
    expect(repo.ideas[0].status).toBe('NEW');
    expect(repo.ideas[0].targetPlatforms).toEqual([
      { platform: 'tiktok', transferProb: 0.68, n: 41, note: '' },
    ]);
  });

  it('updates a NEW idea in place: topic, claim, score, why, targets', async () => {
    const { repo, service } = make();
    await service.upsertContract('orgA', contract());
    const r = await service.upsertContract(
      'orgA',
      contract({ topic: 'New topic', claim: 'New hook', score: 0.5, why: ['Short reason'] } as any)
    );
    expect(r.action).toBe('updated');
    expect(repo.ideas).toHaveLength(1);
    expect(repo.ideas[0]).toMatchObject({ status: 'NEW', topic: 'New topic', claim: 'New hook', score: 0.5, why: ['Short reason'] });
  });

  it.each(['APPROVED', 'MADE', 'POSTED'])('leaves a %s idea unchanged and returns 200-style skipped', async (st) => {
    const { repo, service } = make();
    await service.upsertContract('orgA', contract());
    Object.assign(repo.ideas[0], { status: st, feedback: 'more', dropReason: 'x' });
    const r = await service.upsertContract('orgA', contract({ score: 0.5, topic: 'Changed', status: 'new' } as any));
    expect(r).toMatchObject({ action: 'skipped', reason: 'already_actioned' });
    expect(repo.ideas[0]).toMatchObject({ status: st, feedback: 'more', dropReason: 'x', score: 0.78 });
    expect(repo.ideas[0].topic).not.toBe('Changed');
  });

  it('skips a dropped idea and keeps it dropped', async () => {
    const { repo, service } = make();
    await service.upsertContract('orgA', contract());
    repo.ideas[0].status = 'DROPPED';
    const r = await service.upsertContract('orgA', contract({ score: 0.9 }));
    expect(r).toMatchObject({ action: 'skipped', reason: 'dropped_by_user' });
    expect(repo.ideas[0].status).toBe('DROPPED');
    expect(repo.ideas[0].score).toBe(0.78);
  });

  it('revives a purged idea instead of colliding on the unique key', async () => {
    const { repo, service } = make();
    await service.upsertContract('orgA', contract());
    repo.ideas[0].deletedAt = new Date();
    const r = await service.upsertContract('orgA', contract());
    expect(r.action).toBe('updated');
    expect(repo.ideas).toHaveLength(1);
    expect(repo.ideas[0].deletedAt).toBeNull();
  });
});

describe('IdeaService status moves', () => {
  it('moves an approved idea to POSTED once a tagged post is PUBLISHED', async () => {
    const { repo, service } = make();
    seedIdea(repo, { status: 'APPROVED' });
    repo.posts.push({
      organizationId: 'orgA',
      tag: 'idea:oe_example_youtube_0123456789',
      id: 'p9',
      state: 'PUBLISHED',
    });
    await service.syncStatusFromPosts('orgA');
    await service.syncStatusFromPosts('orgA');
    expect(repo.ideas[0]).toMatchObject({ status: 'POSTED', postedPostId: 'p9' });
  });

  it('does not let the UI set approved or posted through PATCH', async () => {
    const { repo, service } = make();
    seedIdea(repo);
    await expect(service.updateStatus('orgA', 'i1', { status: 'approved' })).rejects.toBeDefined();
    await expect(service.updateStatus('orgA', 'i1', { status: 'posted' })).rejects.toBeDefined();
    expect(repo.ideas[0].status).toBe('NEW');
  });

  it('drops with a reason and undoes with status new', async () => {
    const { repo, service } = make();
    seedIdea(repo);
    await service.updateStatus('orgA', 'i1', { status: 'dropped', reason: 'off_niche' });
    expect(repo.ideas[0]).toMatchObject({ status: 'DROPPED', dropReason: 'off_niche' });
    await service.updateStatus('orgA', 'i1', { status: 'new' });
    expect(repo.ideas[0]).toMatchObject({ status: 'NEW', dropReason: null });
  });
});

describe('IdeaService.purgeStaleIdeas (YouTube 30-day rule)', () => {
  const NOW = new Date('2026-12-31T00:00:00Z');
  const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000);
  const youtube = (over: Row = {}): Row => ({
    sourcePlatform: 'youtube',
    sourceUrl: 'https://example.com/v/1',
    sourceChannel: 'Example Channel',
    sourceOutlier: 5.2,
    sourcePercentile: 98,
    sourcePublishedAt: daysAgo(40),
    sourceThumbnailUrl: 'https://i.ytimg.com/vi/a/b.jpg',
    sourceEmbedUrl: 'https://www.youtube.com/embed/a',
    sourceHook: 'Their title',
    score: 0.8,
    why: ['5.2x its channel'],
    factors: { outlier: { value: 1, weight: 1, reason: '5.2x' } },
    analysis: { belief: 'x' },
    sound: { summary: 'x' },
    provenance: { engine: 'e', generated_at: 'g', inputs: ['video a'] },
    lastSyncedAt: daysAgo(31),
    ...over,
  });
  const cleared = {
    sourceUrl: null,
    sourceChannel: null,
    sourceOutlier: null,
    sourcePercentile: null,
    sourcePublishedAt: null,
    sourceThumbnailUrl: null,
    sourceEmbedUrl: null,
    sourceHook: null,
    score: null,
    why: [],
    provenance: { engine: 'e', generated_at: 'g' },
    targetPlatforms: [{ platform: 'tiktok', transferProb: null, n: 0, note: '' }],
  };

  it('purges at 31 days and not at 29', async () => {
    const { repo, service } = make();
    seedIdea(repo, youtube({ id: 'i1' }));
    seedIdea(repo, youtube({ id: 'i2', lastSyncedAt: daysAgo(29) }));
    expect(await service.purgeStaleIdeas(NOW)).toBe(1);
    expect(repo.ideas[0]).toMatchObject({ ...cleared, deletedAt: NOW });
    expect(repo.ideas[1]).toMatchObject({ sourceHook: 'Their title', deletedAt: null });
  });

  it.each(['APPROVED', 'MADE', 'POSTED'])(
    'keeps a %s idea with our own words, without the source data',
    async (status) => {
      const { repo, service } = make();
      seedIdea(repo, youtube({ status, draftGroup: 'g1' }));
      await service.purgeStaleIdeas(NOW);
      expect(repo.ideas[0]).toMatchObject({
        ...cleared,
        status,
        draftGroup: 'g1',
        topic: 'Example topic',
        claim: 'Example claim',
        deletedAt: null,
      });
    }
  );

  it('soft-deletes a dropped idea and removes a title repeated as our words', async () => {
    const { repo, service } = make();
    seedIdea(repo, youtube({ id: 'i1', status: 'DROPPED' }));
    seedIdea(repo, youtube({ id: 'i2', status: 'MADE', topic: 'their  TITLE', claim: 'Their title' }));
    await service.purgeStaleIdeas(NOW);
    expect(repo.ideas[0].deletedAt).toBe(NOW);
    expect(repo.ideas[1]).toMatchObject({ topic: 'Idea from a YouTube video', claim: null });
  });

  it('works through batches, runs twice without harm, and leaves other sources', async () => {
    const { repo, service } = make();
    for (let n = 0; n < 250; n++) {
      seedIdea(repo, youtube({ id: `y${1000 + n}`, status: n % 2 ? 'NEW' : 'APPROVED' }));
    }
    seedIdea(repo, youtube({ id: 'z1', sourcePlatform: 'tiktok' }));
    seedIdea(repo, youtube({ id: 'z2', externalId: 'followup:sequel_idea:p1' }));
    expect(await service.purgeStaleIdeas(NOW)).toBe(250);
    expect(await service.purgeStaleIdeas(NOW)).toBe(0);
    expect(repo.ideas.slice(250).every((i: Row) => i.sourceUrl && !i.deletedAt)).toBe(true);
  });

  it('revives a purged idea the engine pushes again, and renews an approved one', async () => {
    const { repo, service } = make();
    await service.upsertContract('orgA', contract());
    await service.upsertContract('orgA', contract({ id: 'oe_example_youtube_0123456788' }));
    repo.ideas[1].status = 'APPROVED';
    for (const i of repo.ideas) i.lastSyncedAt = daysAgo(31);
    await service.purgeStaleIdeas(NOW);
    await service.upsertContract('orgA', contract());
    await service.upsertContract('orgA', contract({ id: 'oe_example_youtube_0123456788' }));
    for (const i of repo.ideas) {
      expect(i).toMatchObject({ deletedAt: null, sourceUrl: 'https://example.com/v/1' });
      expect(i.lastSyncedAt.getTime()).not.toBe(daysAgo(31).getTime());
    }
    expect(repo.ideas[1].status).toBe('APPROVED');
  });
});

describe('IdeaService.list platform filter', () => {
  // 450 ideas; every third one targets Instagram (150), written in mixed case
  const seeded = () => {
    const { repo, service } = make();
    for (let n = 0; n < 450; n++) {
      seedIdea(repo, {
        id: `p${n}`,
        targetPlatforms: [{ platform: n % 3 === 2 ? 'InstaGram' : 'tiktok' }],
      });
    }
    return service;
  };

  it('counts the limit in matching ideas and follows the cursor to the end', async () => {
    const service = seeded();
    const first = await service.list('orgA', { platform: 'instagram' } as any);
    expect(first.ideas).toHaveLength(100);
    expect(first.ideas[99].id).toBe('p299');
    expect(first.nextCursor).toBe('p299');
    const second = await service.list('orgA', {
      platform: 'INSTAGRAM',
      cursor: first.nextCursor,
    } as any);
    expect(second.ideas).toHaveLength(50);
    expect(second.ideas[0].id).toBe('p302');
    expect(second.nextCursor).toBeNull();
  });

  it('has no next page when the matches end exactly on the limit', async () => {
    const res = await seeded().list('orgA', {
      platform: 'instagram',
      limit: 150,
    } as any);
    expect(res.ideas).toHaveLength(150);
    expect(res.nextCursor).toBeNull();
  });
});

describe('IdeaService draft media mark', () => {
  const draft = (image: string | null) => ({
    organizationId: 'orgA',
    group: 'g1',
    image,
    tag: 'other',
    state: 'DRAFT',
  });
  const listed = async (image: string | null, sync = true) => {
    const { repo, service } = make();
    seedIdea(repo, { status: 'APPROVED', draftGroup: 'g1' });
    repo.posts.push(draft(image) as any);
    return (await service.list('orgA', {} as any, sync)).ideas[0] as any;
  };

  it('marks a draft with no picture or video', async () => {
    expect((await listed('[]')).draftNeedsMedia).toBe(true);
    expect((await listed('[{"id":"m"}]')).draftNeedsMedia).toBe(false);
  });

  it('adds nothing to public API reads', async () => {
    expect((await listed('[]', false)).draftNeedsMedia).toBeUndefined();
  });
});
