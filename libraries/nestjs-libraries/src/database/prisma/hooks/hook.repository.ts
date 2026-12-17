import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// Explicit select: never hand back a raw row.
export const hookSelect = {
  id: true,
  externalId: true,
  formula: true,
  category: true,
  whyItWorks: true,
  platform: true,
  exampleUrl: true,
  exampleThumbnailUrl: true,
  exampleChannel: true,
  bestOutlier: true,
  timesSeen: true,
  saved: true,
  lastSeenAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.HookSelect;

export type HookRow = Prisma.HookGetPayload<{ select: typeof hookSelect }>;

export type HookListFilter = {
  category?: string;
  platform?: string;
  q?: string;
  saved?: boolean;
  sort: 'outlier' | 'seen' | 'recent';
  cursor?: string;
  limit: number;
};

@Injectable()
export class HookRepository {
  constructor(private _hook: PrismaRepository<'hook'>) {}

  private where(orgId: string, f: Partial<HookListFilter>): Prisma.HookWhereInput {
    return {
      organizationId: orgId,
      deletedAt: null,
      ...(f.category ? { category: f.category } : {}),
      ...(f.platform ? { platform: f.platform } : {}),
      ...(f.saved ? { saved: true } : {}),
      ...(f.q
        ? {
            OR: [
              { formula: { contains: f.q, mode: 'insensitive' } },
              { whyItWorks: { contains: f.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }

  list(orgId: string, f: HookListFilter) {
    const orderBy: Prisma.HookOrderByWithRelationInput[] =
      f.sort === 'seen'
        ? [{ timesSeen: 'desc' }, { id: 'asc' }]
        : f.sort === 'recent'
        ? [{ createdAt: 'desc' }, { id: 'asc' }]
        : [{ bestOutlier: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }];
    return this._hook.model.hook.findMany({
      where: this.where(orgId, f),
      orderBy,
      take: f.limit,
      ...(f.cursor ? { cursor: { id: f.cursor }, skip: 1 } : {}),
      select: hookSelect,
    });
  }

  // facets ignore the category/platform filters so the chips keep their counts
  categoryCounts(orgId: string, f: Partial<HookListFilter>) {
    return this._hook.model.hook.groupBy({
      by: ['category'],
      where: this.where(orgId, { ...f, category: undefined }),
      _count: { _all: true },
    });
  }

  platforms(orgId: string) {
    return this._hook.model.hook.groupBy({
      by: ['platform'],
      where: { organizationId: orgId, deletedAt: null },
    });
  }

  // includes a soft-deleted row so it is revived, not duplicated
  getByExternalId(orgId: string, externalId: string) {
    return this._hook.model.hook.findFirst({
      where: { organizationId: orgId, externalId },
      select: { id: true, deletedAt: true },
    });
  }

  create(data: Prisma.HookUncheckedCreateInput) {
    return this._hook.model.hook.create({ data, select: { id: true } });
  }

  // `saved` is deliberately not part of the update type used by the engine
  async updateFromEngine(
    orgId: string,
    id: string,
    data: Omit<Prisma.HookUncheckedUpdateManyInput, 'saved' | 'organizationId'>
  ) {
    const res = await this._hook.model.hook.updateMany({
      where: { id, organizationId: orgId },
      data,
    });
    return res.count;
  }

  async setSaved(orgId: string, id: string, saved: boolean) {
    const res = await this._hook.model.hook.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data: { saved },
    });
    return res.count;
  }
}
