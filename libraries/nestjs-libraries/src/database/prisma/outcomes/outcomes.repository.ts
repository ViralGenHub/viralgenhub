import { Injectable } from '@nestjs/common';
import { OutcomeStatus, Prisma } from '@prisma/client';
import { engagementsOf } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcome.metrics';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// Never a raw row: Integration holds tokens, so only these fields leave.
const channel = {
  id: true,
  name: true,
  picture: true,
  providerIdentifier: true,
  customerId: true,
} as const;

const outcomeSelect = {
  id: true,
  postId: true,
  integrationId: true,
  providerIdentifier: true,
  ageHours: true,
  takenAt: true,
  status: true,
  reason: true,
  views: true,
  likes: true,
  comments: true,
  shares: true,
  saves: true,
  reach: true,
  metric: true,
  baselineMedian: true,
  baselineN: true,
  ratio: true,
  ownWin: true,
} as const;

export type OutcomeRow = Prisma.PostOutcomeGetPayload<{
  select: typeof outcomeSelect;
}>;

@Injectable()
export class OutcomesRepository {
  constructor(
    private _outcome: PrismaRepository<'postOutcome'>,
    private _post: PrismaRepository<'post'>,
    private _integration: PrismaRepository<'integration'>,
    private _tags: PrismaRepository<'tags'>
  ) {}

  // Published root posts inside the window that may still lack an outcome row.
  findCandidates(params: {
    orgIds: string[] | null;
    from: Date;
    to: Date;
    limit: number;
  }) {
    return this._post.model.post.findMany({
      where: {
        state: 'PUBLISHED',
        deletedAt: null,
        parentPostId: null,
        releaseId: { not: null, notIn: ['missing'] },
        publishDate: { gte: params.from, lte: params.to },
        ...(params.orgIds ? { organizationId: { in: params.orgIds } } : {}),
        integration: { deletedAt: null, disabled: false },
      },
      orderBy: { publishDate: 'asc' },
      take: params.limit,
      select: {
        id: true,
        organizationId: true,
        integrationId: true,
        publishDate: true,
        integration: { select: { providerIdentifier: true } },
        outcomes: { select: { ageHours: true, status: true } },
        organization: {
          select: {
            subscription: {
              select: { subscriptionTier: true, deletedAt: true },
            },
          },
        },
      },
    });
  }

  findOutcome(postId: string, ageHours: number) {
    return this._outcome.model.postOutcome.findUnique({
      where: { postId_ageHours: { postId, ageHours } },
      select: { id: true, status: true },
    });
  }

  getPostForSnapshot(postId: string) {
    return this._post.model.post.findFirst({
      where: { id: postId, deletedAt: null },
      select: {
        id: true,
        organizationId: true,
        integrationId: true,
        publishDate: true,
        settings: true,
        integration: { select: { providerIdentifier: true } },
      },
    });
  }

  save(
    data: Omit<Prisma.PostOutcomeUncheckedCreateInput, 'id' | 'takenAt'>
  ) {
    return this._outcome.model.postOutcome.upsert({
      where: {
        postId_ageHours: { postId: data.postId, ageHours: data.ageHours },
      },
      create: data,
      update: data,
      select: { id: true },
    });
  }

  // Earlier numbers of the same channel at the same age, for the median.
  async baselineValues(params: {
    integrationId: string;
    ageHours: number;
    metric: 'views' | 'likes' | 'engagements';
    excludePostId: string;
    since: Date;
  }): Promise<number[]> {
    const rows = await this._outcome.model.postOutcome.findMany({
      where: {
        integrationId: params.integrationId,
        ageHours: params.ageHours,
        status: 'OK' as OutcomeStatus,
        metric: params.metric,
        postId: { not: params.excludePostId },
        takenAt: { gte: params.since },
        // stories have no lasting views and never feed a baseline
        // (NULL settings must stay in: NOT LIKE alone would drop them)
        post: {
          OR: [
            { settings: null },
            { NOT: { settings: { contains: '"post_type":"story"' } } },
          ],
        },
      },
      select: { views: true, likes: true, comments: true, shares: true },
    });
    return rows
      .map((r) =>
        params.metric === 'views'
          ? r.views
          : params.metric === 'engagements'
            ? engagementsOf(r)
            : r.likes
      )
      .filter((v): v is number => typeof v === 'number');
  }

  listResults(
    orgId: string,
    params: {
      since: Date;
      customerId?: string;
      integrationId?: string;
      cursor?: string;
      limit: number;
    }
  ) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        state: 'PUBLISHED',
        deletedAt: null,
        parentPostId: null,
        publishDate: { gte: params.since },
        ...(params.integrationId ? { integrationId: params.integrationId } : {}),
        ...(params.customerId
          ? { integration: { customerId: params.customerId } }
          : {}),
      },
      orderBy: [{ publishDate: 'desc' }, { id: 'asc' }],
      take: params.limit,
      ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        content: true,
        publishDate: true,
        releaseURL: true,
        releaseId: true,
        settings: true,
        integration: { select: channel },
        outcomes: {
          orderBy: { ageHours: 'asc' },
          select: outcomeSelect,
        },
      },
    });
  }

  listWins(orgId: string, since: Date) {
    return this._outcome.model.postOutcome.findMany({
      where: { organizationId: orgId, ownWin: true, takenAt: { gte: since } },
      orderBy: { takenAt: 'desc' },
      take: 50,
      select: {
        ...outcomeSelect,
        post: {
          select: {
            id: true,
            content: true,
            publishDate: true,
            releaseURL: true,
            integration: { select: channel },
          },
        },
      },
    });
  }

  // Public API: rows of one organization, oldest first so a collector can
  // page forward with the last takenAt.
  listForOrg(
    orgId: string,
    params: { since?: Date; postId?: string; cursor?: string; limit: number }
  ) {
    return this._outcome.model.postOutcome.findMany({
      where: {
        organizationId: orgId,
        ...(params.postId ? { postId: params.postId } : {}),
        ...(params.since ? { takenAt: { gte: params.since } } : {}),
      },
      orderBy: [{ takenAt: 'asc' }, { id: 'asc' }],
      take: params.limit,
      ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
      select: outcomeSelect,
    });
  }

  getPostForFollowup(orgId: string, postId: string) {
    return this._post.model.post.findFirst({
      where: {
        id: postId,
        organizationId: orgId,
        deletedAt: null,
        parentPostId: null,
      },
      select: {
        id: true,
        content: true,
        image: true,
        settings: true,
        state: true,
        publishDate: true,
        releaseURL: true,
        group: true,
        integration: { select: channel },
      },
    });
  }

  siblingChannels(orgId: string, customerId: string | null, excludeId: string) {
    return this._integration.model.integration.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        disabled: false,
        inBetweenSteps: false,
        refreshNeeded: false,
        customerId,
        id: { not: excludeId },
      },
      select: channel,
    });
  }

  // Non-deleted posts of the organization carrying a tag with this name.
  // marker = "<kind>:<postId>", stored by the follow-up in the draft's settings
  postsWithFollowup(orgId: string, marker: string) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        settings: { contains: `"__followup":${JSON.stringify(marker)}` },
      },
      select: { id: true, integrationId: true, group: true },
    });
  }

  postsInGroup(orgId: string, group: string) {
    return this._post.model.post.findMany({
      where: { organizationId: orgId, deletedAt: null, group },
      select: { integrationId: true },
    });
  }

  findTagByName(orgId: string, name: string) {
    return this._tags.model.tags.findFirst({
      where: { orgId, name, deletedAt: null },
      select: { id: true, name: true },
    });
  }
}
