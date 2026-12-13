jest.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({
  PrismaRepository: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository',
  () => ({ OrganizationRepository: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/overview.repository',
  () => ({ OverviewRepository: class {} })
);

import { OverviewService } from './overview.service';

const org = (id: string, disabled = false, tier?: string) => ({
  id,
  name: `Org ${id}`,
  users: [{ disabled, role: 'ADMIN' }],
  subscription: tier ? { subscriptionTier: tier } : null,
});

const build = (orgs: any[], counts: any = {}) => {
  const organizationRepository = {
    getOrgsByUserId: jest.fn().mockResolvedValue(orgs),
  };
  const overviewRepository = {
    getCounts: jest.fn().mockResolvedValue({
      channelsTotal: new Map(),
      channelsDisconnected: new Map(),
      nextScheduled: new Map(),
      published7d: new Map(),
      failed24h: new Map(),
      drafts: new Map(),
      newIdeas: new Map(),
      ownWins7d: new Map(),
      ...counts,
    }),
  };
  return {
    service: new OverviewService(
      organizationRepository as any,
      overviewRepository as any
    ),
    organizationRepository,
    overviewRepository,
  };
};

describe('OverviewService', () => {
  it('only asks for counts of workspaces the user is an active member of', async () => {
    const { service, overviewRepository } = build([
      org('a'),
      org('b', true),
      { id: 'c', name: 'C', users: [], subscription: null },
    ]);
    const res = await service.getOverview('u1');
    expect(res.workspaces.map((w) => w.id)).toEqual(['a']);
    expect(overviewRepository.getCounts.mock.calls[0][0]).toEqual(['a']);
  });

  it('looks workspaces up by the calling user only', async () => {
    const { service, organizationRepository } = build([org('a')]);
    await service.getOverview('u9');
    expect(organizationRepository.getOrgsByUserId).toHaveBeenCalledWith('u9');
  });

  it('maps counts, plan and next post, defaulting to zero and FREE', async () => {
    const next = new Date('2026-12-20T10:00:00Z');
    const { service } = build([org('a', false, 'PRO'), org('b')], {
      channelsTotal: new Map([['a', 5]]),
      channelsDisconnected: new Map([['a', 2]]),
      nextScheduled: new Map([['a', next]]),
      published7d: new Map([['a', 9]]),
      failed24h: new Map([['a', 1]]),
      drafts: new Map([['a', 3]]),
      newIdeas: new Map([['a', 4]]),
      ownWins7d: new Map([['a', 2]]),
    });
    const res = await service.getOverview('u1');
    expect(res.workspaces[0]).toEqual({
      id: 'a',
      name: 'Org a',
      plan: 'PRO',
      channels: 5,
      disconnectedChannels: 2,
      nextScheduledAt: next.toISOString(),
      publishedLast7Days: 9,
      failedLast24Hours: 1,
      drafts: 3,
      newIdeas: 4,
      ownWinsLast7Days: 2,
    });
    expect(res.workspaces[1]).toMatchObject({
      plan: 'FREE',
      channels: 0,
      nextScheduledAt: null,
      drafts: 0,
      newIdeas: 0,
      ownWinsLast7Days: 0,
    });
  });

  describe('isAllowed', () => {
    const { service } = build([]);
    const prev = { ...process.env };
    afterEach(() => {
      process.env = { ...prev };
    });
    it('needs 2+ workspaces', () => {
      expect(service.isAllowed({ isSuperAdmin: true }, 'a', 1)).toBe(false);
    });
    it('allows a super admin with 2+ workspaces', () => {
      delete process.env.ENGINE_UI_ORGS;
      delete process.env.PREVIEW_ORGS;
      expect(service.isAllowed({ isSuperAdmin: true }, 'a', 2)).toBe(true);
    });
    it('allows an ENGINE_UI_ORGS workspace, not others', () => {
      process.env.ENGINE_UI_ORGS = 'x, a';
      expect(service.isAllowed({}, 'a', 2)).toBe(true);
      expect(service.isAllowed({}, 'z', 2)).toBe(false);
    });
    it('falls back to PREVIEW_ORGS when ENGINE_UI_ORGS is unset', () => {
      delete process.env.ENGINE_UI_ORGS;
      process.env.PREVIEW_ORGS = 'a';
      expect(service.isAllowed({}, 'a', 2)).toBe(true);
    });
  });
});
