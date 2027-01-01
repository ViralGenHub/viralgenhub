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
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository',
  () => ({ OrganizationRepository: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/overview.repository',
  () => ({ OverviewRepository: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/security/security.service',
  () => ({ SecurityService: class {} })
);
jest.mock(
  '@gitroom/backend/services/auth/permissions/permissions.service',
  () => ({ PermissionsService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: { set: async () => 'OK', del: async () => 1 },
}));

import { readFileSync } from 'fs';
import { join } from 'path';
import { IdeaWorkspacesController } from './idea.workspaces.controller';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';
import { IdeaWorkspacesService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.workspaces.service';
import { OverviewService } from '@gitroom/nestjs-libraries/database/prisma/organizations/overview.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import { sameTopic } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.similar';

type Row = Record<string, any>;

// A is the workspace the session is in; B is a second one; C is another of the
// user's without the Ideas feature; D belongs to somebody else
const makeWorld = () => {
  const memberships: Row[] = [
    { id: 'A', name: 'Alpha', disabled: false },
    { id: 'B', name: 'Beta', disabled: false },
    { id: 'C', name: 'Gamma', disabled: false },
  ];
  const ideas: Row[] = [];
  const posts: Row[] = [];
  const tags: Row[] = [];
  const integrations: Row[] = ['A', 'B'].map((o) => ({
    id: `yt-${o}`,
    organizationId: o,
    name: `yt ${o}`,
    providerIdentifier: 'youtube',
    customerId: null,
  }));

  const add = (org: string, over: Row = {}) => {
    const n = ideas.length + 1;
    const row: Row = {
      id: `i${String(n).padStart(3, '0')}`,
      organizationId: org,
      externalId: `engine-${n}`,
      customerId: null,
      status: 'NEW',
      statusChangedAt: null,
      topic: `Unrelated subject number${n}`,
      claim: `Our own angle ${n}`,
      sourcePlatform: 'youtube',
      sourceUrl: 'https://youtube.com/watch?v=x',
      sourceChannel: 'Some channel',
      sourceOutlier: 4.2,
      sourcePercentile: 90,
      sourceThumbnailUrl: 'https://i.ytimg.com/x.jpg',
      sourceEmbedUrl: 'https://www.youtube-nocookie.com/embed/x',
      sourceHook: 'Their title',
      score: 0.5,
      why: ['4.2x the median'],
      factors: { outlier: { value: 1, weight: 1, reason: 'r' } },
      analysis: { belief: 'b' },
      sound: { summary: 's' },
      targetPlatforms: [
        { platform: 'youtube', transferProb: 0.7, n: 40, note: 'n' },
      ],
      formatClass: 'explainer',
      blueprintRef: 'bp',
      provenance: { engine: 'outlier', inputs: ['x'] },
      feedback: null,
      draftGroup: null,
      expiresAt: null,
      deletedAt: null,
      ...over,
    };
    ideas.push(row);
    return row;
  };

  const listOf = (orgIds: string[], f: any) => {
    const all = ideas
      .filter(
        (i) =>
          orgIds.includes(i.organizationId) &&
          !i.deletedAt &&
          (!f.status || i.status === f.status.toUpperCase())
      )
      .sort(
        (a, b) =>
          (b.score ?? -1) - (a.score ?? -1) || a.id.localeCompare(b.id)
      );
    const from = f.cursor ? all.findIndex((i) => i.id === f.cursor) + 1 : 0;
    return all.slice(from, from + f.limit).map((r) => ({ ...r }));
  };

  const ideaRepo: any = {
    list: async (org: string, f: any): Promise<any> =>
      listOf([org], f).map(({ organizationId, ...r }) => r),
    listAcross: jest.fn(async (orgIds: string[], f: any) => listOf(orgIds, f)),
    isInOrgs: async (orgIds: string[], id: string) =>
      ideas.some((i) => i.id === id && orgIds.includes(i.organizationId)),
    listForSync: async (): Promise<any> => [],
    listForSyncAcross: jest.fn(async (orgIds: string[]) =>
      ideas.filter(
        (i) =>
          orgIds.includes(i.organizationId) &&
          ['APPROVED', 'MADE'].includes(i.status)
      )
    ),
    listRecentlyWorkedOn: async (orgIds: string[], since: Date) =>
      ideas.filter(
        (i) =>
          orgIds.includes(i.organizationId) &&
          ['APPROVED', 'MADE', 'POSTED'].includes(i.status) &&
          i.statusChangedAt >= since
      ),
    getById: async (org: string, id: string): Promise<any> =>
      ideas.find(
        (i) => i.id === id && i.organizationId === org && !i.deletedAt
      ) || null,
    getByExternalId: async (org: string, ext: string): Promise<any> =>
      ideas.find((i) => i.organizationId === org && i.externalId === ext) ||
      null,
    create: async (d: Row) => {
      if (
        ideas.some(
          (i) =>
            i.organizationId === d.organizationId &&
            i.externalId === d.externalId
        )
      ) {
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      }
      const row: Row = {
        id: `i${String(ideas.length + 1).padStart(3, '0')}`,
        deletedAt: null,
        ...d,
      };
      ideas.push(row);
      return row;
    },
    update: async (org: string, id: string, d: Row, all = false) => {
      const row = ideas.find((i) => i.id === id && i.organizationId === org);
      if (!row || (row.deletedAt && !all)) return 0;
      Object.assign(row, d);
      return 1;
    },
    findIntegrations: async (org: string) =>
      integrations.filter((i) => i.organizationId === org),
    postsWithTag: async (): Promise<any> => [],
    postsInGroups: async (orgs: string[], groups: string[]) =>
      posts.filter(
        (p) => orgs.includes(p.organizationId) && groups.includes(p.group)
      ),
    hasPostsInGroup: async (): Promise<any> => null,
    postGroup: async (org: string, id: string): Promise<any> =>
      posts.find((p) => p.id === id && p.organizationId === org) || null,
    getCustomer: async (): Promise<any> => null,
  };

  const postsService: any = {
    getTags: async (org: string) => tags.filter((t) => t.orgId === org),
    createTag: async (org: string, body: Row) => {
      const tag = { id: `t${tags.length}`, orgId: org, ...body };
      tags.push(tag);
      return tag;
    },
    createPost: async (org: string, body: any) => {
      const post = {
        id: `p${posts.length}`,
        organizationId: org,
        type: body.type,
        integrationId: body.posts[0].integration.id,
        group: body.posts[0].group,
      };
      posts.push(post);
      return [{ postId: post.id, integration: post.integrationId }];
    },
    deletePost: async (): Promise<any> => null,
  };

  const orgRepo: any = {
    getOrgsByUserId: async () =>
      memberships.map((m) => ({
        id: m.id,
        name: m.name,
        createdAt: new Date('2026-01-01'),
        requireTwoFactorSince: m.requireTwoFactorSince || null,
        users: [{ disabled: m.disabled, role: m.role || 'ADMIN' }],
        subscription: null,
      })),
  };
  const overviewRepo: any = {
    newIdeaCounts: async (ids: string[]) =>
      new Map(
        ids.map((id) => [
          id,
          ideas.filter((i) => i.organizationId === id && i.status === 'NEW')
            .length,
        ])
      ),
  };
  const security: any = {
    policyFor: jest.fn(async () => ({ blocked: true })),
  };
  const permissions: any = {
    check: jest.fn(async () => ({ can: () => true })),
  };

  const ideaService = new IdeaService(
    ideaRepo,
    postsService,
    { getSets: async (): Promise<any> => [] } as any,
    { getDefaultSignature: async (): Promise<any> => null } as any
  );
  const service = new IdeaWorkspacesService(
    ideaService,
    ideaRepo,
    new OverviewService(orgRepo, overviewRepo),
    overviewRepo,
    security,
    new EngineFeatures()
  );
  const controller = new IdeaWorkspacesController(
    service,
    ideaService,
    permissions
  );
  return {
    controller,
    memberships,
    ideas,
    posts,
    tags,
    add,
    ideaRepo,
    permissions,
    security,
  };
};

const user: any = { id: 'u1', isSuperAdmin: false };
const code = (c: string) => ({ response: { code: c } });
const gone = { status: 404, ...code('workspace_not_found') };

describe('Ideas across workspaces', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.ENGINE_UI_ORGS = 'A,B,D';
    delete process.env.ENGINE_UI_MODE;
  });
  afterAll(() => {
    process.env = env;
  });

  it('is served behind the sign-in middleware', () => {
    const src = readFileSync(join(__dirname, '../api.module.ts'), 'utf8');
    const list = src.slice(src.indexOf('const authenticatedController'));
    expect(list.slice(0, list.indexOf('];'))).toContain(
      'IdeaWorkspacesController'
    );
  });

  it('lists only workspaces the user may use, each idea labelled', async () => {
    const w = makeWorld();
    w.add('A');
    w.add('B');
    w.add('C');
    w.add('D');
    const res = await w.controller.list(user, {});
    expect(res.ideas.map((i: any) => [i.workspaceId, i.workspaceName])).toEqual(
      [
        ['A', 'Alpha'],
        ['B', 'Beta'],
      ]
    );
    expect(res.ideas[0]).not.toHaveProperty('organizationId');
    expect((await w.controller.workspaces(user)).workspaces).toEqual([
      { id: 'A', name: 'Alpha', newIdeas: 1 },
      { id: 'B', name: 'Beta', newIdeas: 1 },
    ]);
    // one read for the whole set
    expect(w.ideaRepo.listAcross).toHaveBeenCalledTimes(1);
    expect(w.ideaRepo.listForSyncAcross).toHaveBeenCalledWith(['A', 'B']);
  });

  it.each([
    ['without the feature', 'C'],
    ['of somebody else', 'D'],
    ['that does not exist', 'nope'],
  ])('refuses a workspace %s with the same answer', async (_n, ws) => {
    const w = makeWorld();
    const idea = w.add(ws);
    const c = w.controller;
    await expect(c.list(user, { workspace: ws })).rejects.toMatchObject(gone);
    await expect(c.warnings(user, ws)).rejects.toMatchObject(gone);
    await expect(c.approve(user, ws, idea.id, {})).rejects.toMatchObject(gone);
    await expect(
      c.update(user, ws, idea.id, { status: 'dropped' })
    ).rejects.toMatchObject(gone);
    await expect(
      c.feedback(user, ws, idea.id, { kind: 'more' })
    ).rejects.toMatchObject(gone);
    await expect(
      c.send(user, ws, idea.id, { targetWorkspaceId: 'A' })
    ).rejects.toMatchObject(gone);
    const mine = w.add('A');
    await expect(
      c.send(user, 'A', mine.id, { targetWorkspaceId: ws })
    ).rejects.toMatchObject(gone);
    expect(idea).toMatchObject({ status: 'NEW', feedback: null });
    expect(w.posts).toEqual([]);
    expect(w.ideas).toHaveLength(2);
  });

  it.each([
    ['disabled in B', (m: Row[]) => (m[1].disabled = true)],
    ['removed from B', (m: Row[]) => m.splice(1, 1)],
    [
      'without the two-factor sign-in B requires',
      (m: Row[]) => (m[1].requireTwoFactorSince = new Date('2026-01-01')),
    ],
  ])('a user %s can neither see nor act on its ideas', async (_n, change) => {
    const w = makeWorld();
    const idea = w.add('B');
    w.add('A');
    const before = await w.controller.list(user, {});
    expect(before.ideas).toHaveLength(2);
    change(w.memberships);
    const res = await w.controller.list(user, {});
    expect(res.ideas.map((i: any) => i.workspaceId)).toEqual(['A']);
    await expect(
      w.controller.approve(user, 'B', idea.id, {})
    ).rejects.toMatchObject(gone);
    await expect(
      w.controller.update(user, 'B', idea.id, { status: 'dropped' })
    ).rejects.toMatchObject(gone);
    await expect(
      w.controller.send(user, 'B', idea.id, { targetWorkspaceId: 'A' })
    ).rejects.toMatchObject(gone);
    expect(idea.status).toBe('NEW');
    expect(w.posts).toEqual([]);
  });

  it('approves in the idea\'s workspace: a draft there, nothing elsewhere', async () => {
    const w = makeWorld();
    const mine = w.add('A');
    const idea = w.add('B');
    w.memberships[1].role = 'USER';
    const res = await w.controller.approve(user, 'B', idea.id, {});
    expect(res.postIds).toHaveLength(1);
    expect(w.posts).toEqual([
      expect.objectContaining({
        organizationId: 'B',
        integrationId: 'yt-B',
        type: 'draft',
      }),
    ]);
    expect(w.tags.every((t) => t.orgId === 'B')).toBe(true);
    expect(idea).toMatchObject({ status: 'APPROVED', approvedByUserId: 'u1' });
    expect(mine.status).toBe('NEW');
    expect(w.permissions.check).toHaveBeenCalledWith(
      'B',
      expect.any(Date),
      'USER',
      [['create', 'posts_per_month']]
    );
  });

  it('does not make a draft when B is out of posts for the month', async () => {
    const w = makeWorld();
    const idea = w.add('B');
    w.permissions.check.mockResolvedValue({ can: () => false });
    await expect(
      w.controller.approve(user, 'B', idea.id, {})
    ).rejects.toMatchObject({ status: 403, ...code('plan_post_limit') });
    expect(w.posts).toEqual([]);
    expect(idea.status).toBe('NEW');
  });

  it('refuses an idea of A addressed to workspace B', async () => {
    const w = makeWorld();
    const idea = w.add('A');
    const no = { status: 404, ...code('idea_not_found') };
    const c = w.controller;
    await expect(c.approve(user, 'B', idea.id, {})).rejects.toMatchObject(no);
    await expect(
      c.update(user, 'B', idea.id, { status: 'dropped' })
    ).rejects.toMatchObject(no);
    await expect(
      c.feedback(user, 'B', idea.id, { kind: 'more' })
    ).rejects.toMatchObject(no);
    await expect(
      c.send(user, 'B', idea.id, { targetWorkspaceId: 'A' })
    ).rejects.toMatchObject(no);
    expect(idea).toMatchObject({ status: 'NEW', feedback: null });
    expect(w.posts).toEqual([]);
  });

  it('sends one copy however often, with nothing from YouTube', async () => {
    const w = makeWorld();
    const idea = w.add('A');
    const send = () =>
      w.controller.send(user, 'A', idea.id, { targetWorkspaceId: 'B' });
    const first = await send();
    const second = await send();
    expect(first.existing).toBe(false);
    expect(second).toEqual({ ...first, existing: true });
    const copies = w.ideas.filter((i) => i.organizationId === 'B');
    expect(copies).toHaveLength(1);
    const copy = copies[0];
    expect(copy).toMatchObject({
      externalId: `copy:${idea.id}`,
      status: 'NEW',
      topic: idea.topic,
      claim: idea.claim,
      formatClass: 'explainer',
      sourcePlatform: 'workspace',
      why: [],
      targetPlatforms: [
        { platform: 'youtube', transferProb: null, n: 0, note: '' },
      ],
      provenance: {
        origin: {
          type: 'workspace_copy',
          workspaceId: 'A',
          ideaId: idea.id,
        },
      },
    });
    for (const field of [
      'sourceUrl',
      'sourceChannel',
      'sourceHook',
      'sourceThumbnailUrl',
      'sourceEmbedUrl',
      'sourceOutlier',
      'sourcePercentile',
      'sourcePublishedAt',
      'score',
      'analysis',
      'factors',
      'sound',
      'blueprintRef',
      'customerId',
    ]) {
      expect(copy[field] ?? null).toBeNull();
    }
    // and sending the copy back does not make a second one in A
    const back = await w.controller.send(user, 'B', copy.id, {
      targetWorkspaceId: 'A',
    });
    expect(back).toEqual({ id: idea.id, workspaceId: 'A', existing: true });
    expect(w.ideas).toHaveLength(2);
    // the copy approves into a draft with our own words
    await w.controller.approve(user, 'B', copy.id, {});
    expect(w.posts[0].organizationId).toBe('B');
  });

  it('does not carry the source\'s title as our topic or claim', async () => {
    const w = makeWorld();
    const idea = w.add('A', {
      topic: 'Their title',
      claim: 'Their  TITLE',
    });
    await expect(
      w.controller.send(user, 'A', idea.id, { targetWorkspaceId: 'B' })
    ).rejects.toMatchObject(code('nothing_to_send'));
    idea.claim = 'What we would say';
    const res = await w.controller.send(user, 'A', idea.id, {
      targetWorkspaceId: 'B',
    });
    expect(w.ideas.find((i) => i.id === res.id)).toMatchObject({
      topic: 'What we would say',
      claim: 'What we would say',
    });
  });

  it('refuses sending to the same workspace', async () => {
    const w = makeWorld();
    const idea = w.add('A');
    await expect(
      w.controller.send(user, 'A', idea.id, { targetWorkspaceId: 'A' })
    ).rejects.toMatchObject(code('same_workspace'));
  });

  it('pages across workspaces with no gaps or repeats', async () => {
    const w = makeWorld();
    for (let n = 0; n < 23; n++) {
      // ties and missing scores, spread over both
      w.add(n % 2 ? 'B' : 'A', { score: n % 5 ? (n % 3) / 3 : null });
      w.add('C');
    }
    for (const platform of [undefined, 'YouTube']) {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await w.controller.list(user, {
          limit: 5,
          cursor,
          platform,
        });
        expect(page.ideas.length).toBeLessThanOrEqual(5);
        seen.push(...page.ideas.map((i: any) => i.id));
        cursor = page.nextCursor || undefined;
      } while (cursor);
      expect(seen).toHaveLength(23);
      expect(new Set(seen).size).toBe(23);
    }
  });

  it('gives nothing for a cursor from outside the allowed set', async () => {
    const w = makeWorld();
    w.add('A', { score: 0.1 });
    const foreign = w.add('D', { score: 0.9 });
    expect(await w.controller.list(user, { cursor: foreign.id })).toEqual({
      ideas: [],
      nextCursor: null,
    });
  });

  it('warns about a sister workspace\'s topic from the last 14 days only', async () => {
    const w = makeWorld();
    const days = (n: number) => new Date(Date.now() - n * 86400000);
    const topic = 'Why the Moon shows one face';
    const open = w.add('A', { topic });
    const other = w.add('B', {
      topic: 'Why does the moon show one face?',
      status: 'POSTED',
      statusChangedAt: days(3),
    });
    const warning = { workspaceName: 'Beta', topic: other.topic };

    const listed = await w.controller.list(user, { status: 'new' });
    expect((listed.ideas[0] as any).warning).toEqual(warning);
    expect(await w.controller.warnings(user, 'A')).toEqual({
      warnings: { [open.id]: warning },
    });
    // a warning, never a block
    expect(await w.controller.approve(user, 'A', open.id, {})).toMatchObject({
      warning,
    });

    open.status = 'NEW';
    other.statusChangedAt = days(20);
    expect((await w.controller.warnings(user, 'A')).warnings).toEqual({});
    // and not from a workspace the user can no longer use
    other.statusChangedAt = days(3);
    w.memberships[1].disabled = true;
    expect((await w.controller.warnings(user, 'A')).warnings).toEqual({});
  });
});

describe('sameTopic', () => {
  it('matches the same words and leaves different topics alone', () => {
    expect(
      sameTopic('How black holes form', 'How a black hole forms')
    ).toBe(true);
    expect(sameTopic('How black holes form', 'How black holes die')).toBe(false);
    expect(sameTopic('The Moon', 'The Moon')).toBe(false);
    expect(sameTopic('', '')).toBe(false);
  });
});
