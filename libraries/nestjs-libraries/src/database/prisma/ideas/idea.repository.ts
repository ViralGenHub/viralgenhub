import { Injectable } from '@nestjs/common';
import { IdeaStatus, Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// Never return a raw row of Integration or User: explicit selects only.
const ideaSelect = {
  id: true,
  customerId: true,
  externalId: true,
  contractVersion: true,
  status: true,
  statusChangedAt: true,
  topic: true,
  claim: true,
  sourcePlatform: true,
  sourceUrl: true,
  sourceChannel: true,
  sourceOutlier: true,
  sourcePercentile: true,
  sourcePublishedAt: true,
  score: true,
  why: true,
  factors: true,
  expiresAt: true,
  targetPlatforms: true,
  formatClass: true,
  blueprintRef: true,
  provenance: true,
  sound: true,
  analysis: true,
  sourceThumbnailUrl: true,
  sourceEmbedUrl: true,
  sourceHook: true,
  feedback: true,
  dropReason: true,
  approvedByType: true,
  createdByAgentId: true,
  draftGroup: true,
  postedPostId: true,
  lastSyncedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.IdeaSelect;

const acrossSelect = {
  ...ideaSelect,
  organizationId: true,
} satisfies Prisma.IdeaSelect;

export type IdeaRow = Prisma.IdeaGetPayload<{ select: typeof ideaSelect }>;

export type IdeaListFilter = {
  status?: string;
  customerId?: string;
  feedback?: string;
  changedSince?: Date;
  sort?: 'score' | 'expiry';
  cursor?: string;
  limit: number;
};

@Injectable()
export class IdeaRepository {
  constructor(
    private _idea: PrismaRepository<'idea'>,
    private _integration: PrismaRepository<'integration'>,
    private _customer: PrismaRepository<'customer'>,
    private _post: PrismaRepository<'post'>
  ) {}

  list(orgId: string, f: IdeaListFilter) {
    return this._idea.model.idea.findMany(this.listArgs(orgId, f, ideaSelect));
  }

  // several workspaces in one query. The caller must pass only workspaces the
  // signed-in user may use; the org id comes back so each row can be labelled
  listAcross(orgIds: string[], f: IdeaListFilter) {
    return this._idea.model.idea.findMany(
      this.listArgs({ in: orgIds }, f, acrossSelect)
    );
  }

  // a paging cursor is only honoured when it points inside the same scope
  async isInOrgs(orgIds: string[], id: string) {
    return !!(await this._idea.model.idea.findFirst({
      where: { id, organizationId: { in: orgIds } },
      select: { id: true },
    }));
  }

  private listArgs<S extends Prisma.IdeaSelect>(
    organizationId: string | { in: string[] },
    f: IdeaListFilter,
    select: S
  ) {
    const notDeleted: Prisma.IdeaWhereInput = { deletedAt: null };
    return {
      where: {
        organizationId,
        ...notDeleted,
        ...(f.status
          ? { status: f.status.toUpperCase() as IdeaStatus }
          : {}),
        ...(f.customerId ? { customerId: f.customerId } : {}),
        ...(f.feedback ? { feedback: f.feedback } : {}),
        ...(f.changedSince ? { updatedAt: { gte: f.changedSince } } : {}),
      },
      orderBy:
        f.sort === 'expiry'
          ? [
              { expiresAt: { sort: 'asc' as const, nulls: 'last' as const } },
              { id: 'asc' as const },
            ]
          : [
              { score: { sort: 'desc' as const, nulls: 'last' as const } },
              { id: 'asc' as const },
            ],
      take: f.limit,
      ...(f.cursor ? { cursor: { id: f.cursor }, skip: 1 } : {}),
      select,
    };
  }

  // approved / made ideas of several workspaces, newest moves first: one
  // bounded query for the whole set
  listForSyncAcross(orgIds: string[]) {
    return this._idea.model.idea.findMany({
      where: {
        organizationId: { in: orgIds },
        deletedAt: null,
        status: { in: ['APPROVED', 'MADE'] },
      },
      orderBy: { statusChangedAt: 'desc' },
      take: 200,
      select: acrossSelect,
    });
  }

  // what these workspaces approved, made or posted since `since`
  listRecentlyWorkedOn(orgIds: string[], since: Date) {
    return this._idea.model.idea.findMany({
      where: {
        organizationId: { in: orgIds },
        deletedAt: null,
        status: { in: ['APPROVED', 'MADE', 'POSTED'] },
        statusChangedAt: { gte: since },
      },
      orderBy: { statusChangedAt: 'desc' },
      take: 500,
      select: { organizationId: true, topic: true },
    });
  }

  listForSync(orgId: string) {
    return this._idea.model.idea.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        status: { in: ['APPROVED', 'MADE'] },
      },
      take: 200,
      select: ideaSelect,
    });
  }

  counts(orgId: string) {
    return this._idea.model.idea.groupBy({
      by: ['status'],
      where: { organizationId: orgId, deletedAt: null },
      _count: { _all: true },
    });
  }

  getById(orgId: string, id: string) {
    return this._idea.model.idea.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
      select: ideaSelect,
    });
  }

  // includes a soft-deleted row: (organizationId, externalId) is unique, so a
  // purged idea that the engine pushes again is revived, not duplicated
  getByExternalId(orgId: string, externalId: string) {
    return this._idea.model.idea.findFirst({
      where: { organizationId: orgId, externalId },
      select: { ...ideaSelect, deletedAt: true },
    });
  }

  create(data: Prisma.IdeaUncheckedCreateInput) {
    return this._idea.model.idea.create({ data, select: ideaSelect });
  }

  // org id in the where clause: an id from another org never matches.
  // includeDeleted is for reviving a purged idea the engine pushed again
  async update(
    orgId: string,
    id: string,
    data: Prisma.IdeaUncheckedUpdateManyInput,
    includeDeleted = false
  ) {
    const res = await this._idea.model.idea.updateMany({
      where: {
        id,
        organizationId: orgId,
        ...(includeDeleted ? {} : { deletedAt: null }),
      },
      data,
    });
    return res.count;
  }

  getCustomer(orgId: string, id: string) {
    return this._customer.model.customer.findFirst({
      where: { id, orgId, deletedAt: null },
      select: { id: true, name: true },
    });
  }

  // what the drafts in these groups hold, for the "needs media" label
  postsInGroups(orgIds: string[], groups: string[]) {
    return this._post.model.post.findMany({
      where: {
        organizationId: { in: orgIds },
        group: { in: groups },
        deletedAt: null,
      },
      select: { group: true, image: true },
    });
  }

  postGroup(orgId: string, postId: string) {
    return this._post.model.post.findFirst({
      where: { id: postId, organizationId: orgId },
      select: { group: true },
    });
  }

  hasPostsInGroup(orgId: string, group: string) {
    return this._post.model.post.findFirst({
      where: { organizationId: orgId, group, deletedAt: null },
      select: { id: true },
    });
  }

  findCustomerByName(orgId: string, name: string) {
    return this._customer.model.customer.findFirst({
      where: {
        orgId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true, name: true },
    });
  }

  // channels an approval may draft for: this org only
  findIntegrations(
    orgId: string,
    f: { ids?: string[]; customerId?: string | null }
  ) {
    return this._integration.model.integration.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        disabled: false,
        ...(f.ids ? { id: { in: f.ids } } : {}),
        ...(!f.ids && f.customerId ? { customerId: f.customerId } : {}),
      },
      select: {
        id: true,
        name: true,
        providerIdentifier: true,
        customerId: true,
      },
    });
  }

  // posts that carry the idea tag, newest first, for the Posted / Made sync
  postsWithTag(orgId: string, tagName: string) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        parentPostId: null,
        tags: { some: { tag: { name: tagName, orgId, deletedAt: null } } },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        state: true,
        group: true,
        image: true,
        integrationId: true,
      },
    });
  }

  // YouTube 30-day rule, all workspaces: rows not synced since `before` that
  // still hold source data, or are untouched and still on the board. A row
  // that has been purged no longer matches. Follow-up ideas are made from the
  // user's own posts, not from the engine, and are left alone.
  listStaleYoutube(before: Date, afterId: string, take: number) {
    return this._idea.model.idea.findMany({
      where: {
        id: { gt: afterId },
        sourcePlatform: 'youtube',
        lastSyncedAt: { lt: before },
        NOT: { externalId: { startsWith: 'followup:' } },
        OR: [
          { deletedAt: null, status: { in: ['NEW', 'DROPPED'] } },
          { sourceUrl: { not: null } },
          { sourceChannel: { not: null } },
          { sourceOutlier: { not: null } },
          { sourcePercentile: { not: null } },
          { sourcePublishedAt: { not: null } },
          { sourceThumbnailUrl: { not: null } },
          { sourceEmbedUrl: { not: null } },
          { sourceHook: { not: null } },
          { score: { not: null } },
          { factors: { not: Prisma.AnyNull } },
          { analysis: { not: Prisma.AnyNull } },
          { sound: { not: Prisma.AnyNull } },
        ],
      },
      orderBy: { id: 'asc' },
      take,
      select: { ...ideaSelect, deletedAt: true },
    });
  }

  // does nothing if the engine refreshed the row, or the user moved it, since
  // it was read
  async purgeRow(
    row: { id: string; status: IdeaRow['status'] },
    before: Date,
    data: Prisma.IdeaUncheckedUpdateManyInput
  ) {
    const res = await this._idea.model.idea.updateMany({
      where: { id: row.id, status: row.status, lastSyncedAt: { lt: before } },
      data,
    });
    return res.count;
  }
}
