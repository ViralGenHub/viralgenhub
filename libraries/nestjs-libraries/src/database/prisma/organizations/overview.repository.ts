import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';

export interface OverviewCounts {
  channelsTotal: Map<string, number>;
  channelsDisconnected: Map<string, number>;
  nextScheduled: Map<string, Date>;
  published7d: Map<string, number>;
  failed24h: Map<string, number>;
  drafts: Map<string, number>;
}

// Grouped reads for the portfolio overview: one query per figure for ALL the
// given workspaces (never one query per channel or per post).
@Injectable()
export class OverviewRepository {
  constructor(
    private _integration: PrismaRepository<'integration'>,
    private _post: PrismaRepository<'post'>
  ) {}

  async getCounts(orgIds: string[], now = new Date()): Promise<OverviewCounts> {
    const empty: OverviewCounts = {
      channelsTotal: new Map(),
      channelsDisconnected: new Map(),
      nextScheduled: new Map(),
      published7d: new Map(),
      failed24h: new Map(),
      drafts: new Map(),
    };
    if (!orgIds.length) {
      return empty;
    }
    const day = 24 * 60 * 60 * 1000;
    const since7d = new Date(now.getTime() - 7 * day);
    const since24h = new Date(now.getTime() - day);
    // Only the first post of a thread counts as "a post".
    const livePost: {
      organizationId: { in: string[] };
      deletedAt: null;
      parentPostId: null;
    } = {
      organizationId: { in: orgIds },
      deletedAt: null,
      parentPostId: null,
    };

    const [total, disconnected, next, published, failed, drafts] =
      await Promise.all([
        this._integration.model.integration.groupBy({
          by: ['organizationId'],
          where: { organizationId: { in: orgIds }, deletedAt: null },
          _count: { _all: true },
        }),
        this._integration.model.integration.groupBy({
          by: ['organizationId'],
          where: {
            organizationId: { in: orgIds },
            deletedAt: null,
            OR: [{ disabled: true }, { refreshNeeded: true }],
          },
          _count: { _all: true },
        }),
        this._post.model.post.groupBy({
          by: ['organizationId'],
          where: { ...livePost, state: 'QUEUE', publishDate: { gte: now } },
          _min: { publishDate: true },
        }),
        this._post.model.post.groupBy({
          by: ['organizationId'],
          where: {
            ...livePost,
            state: 'PUBLISHED',
            publishDate: { gte: since7d, lte: now },
          },
          _count: { _all: true },
        }),
        this._post.model.post.groupBy({
          by: ['organizationId'],
          where: { ...livePost, state: 'ERROR', updatedAt: { gte: since24h } },
          _count: { _all: true },
        }),
        this._post.model.post.groupBy({
          by: ['organizationId'],
          where: { ...livePost, state: 'DRAFT' },
          _count: { _all: true },
        }),
      ]);

    total.forEach((r) => empty.channelsTotal.set(r.organizationId, r._count._all));
    disconnected.forEach((r) =>
      empty.channelsDisconnected.set(r.organizationId, r._count._all)
    );
    next.forEach((r) => {
      if (r._min.publishDate) {
        empty.nextScheduled.set(r.organizationId, r._min.publishDate);
      }
    });
    published.forEach((r) => empty.published7d.set(r.organizationId, r._count._all));
    failed.forEach((r) => empty.failed24h.set(r.organizationId, r._count._all));
    drafts.forEach((r) => empty.drafts.set(r.organizationId, r._count._all));
    return empty;
  }
}
