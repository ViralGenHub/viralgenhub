import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { audienceFit, FitPost } from '@gitroom/nestjs-libraries/database/prisma/outcomes/audience.fit';
import { engagementsOf, isStorySettings } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcome.metrics';

export const FIT_DAYS = 90;
export const PLAN_DAYS = 14;

@Injectable()
export class AudienceFitService {
  constructor(
    private _post: PrismaRepository<'post'>,
    private _tags: PrismaRepository<'tags'>,
    private _tagsPosts: PrismaRepository<'tagsPosts'>,
    private _outcome: PrismaRepository<'postOutcome'>
  ) {}

  async report(organizationId: string, now = new Date()) {
    const published = await this._post.model.post.findMany({
      where: {
        organizationId,
        state: 'PUBLISHED',
        deletedAt: null,
        parentPostId: null,
        publishDate: { gte: dayjs(now).subtract(FIT_DAYS, 'day').toDate() },
      },
      orderBy: { publishDate: 'desc' },
      take: 2000,
      select: {
        id: true,
        integrationId: true,
        content: true,
        publishDate: true,
        settings: true,
      },
    });
    const ids = published.filter((p) => !isStorySettings(p.settings)).map((p) => p.id);
    const [rows, tags, links, upcoming] = await Promise.all([
      this._outcome.model.postOutcome.findMany({
        where: { organizationId, ageHours: 48, status: 'OK', postId: { in: ids } },
        select: {
          postId: true,
          integrationId: true,
          metric: true,
          views: true,
          likes: true,
          comments: true,
          shares: true,
        },
      }),
      this._tags.model.tags.findMany({
        where: { orgId: organizationId, deletedAt: null },
        select: { id: true, name: true, color: true },
      }),
      this._tagsPosts.model.tagsPosts.findMany({
        where: { postId: { in: ids } },
        select: { postId: true, tagId: true },
      }),
      this._post.model.post.findMany({
        where: {
          organizationId,
          state: 'QUEUE',
          deletedAt: null,
          parentPostId: null,
          publishDate: { gte: now, lte: dayjs(now).add(PLAN_DAYS, 'day').toDate() },
        },
        select: { group: true },
      }),
    ]);
    const names = new Map(tags.map((t) => [t.id, t.name]));
    const tagsOf = (postId: string) =>
      links.filter((l) => l.postId === postId && names.has(l.tagId)).map((l) => l.tagId);
    const fitPosts: FitPost[] = rows.flatMap((r) => {
      const value =
        r.metric === 'views'
          ? r.views
          : r.metric === 'likes'
            ? r.likes
            : r.metric === 'engagements'
              ? engagementsOf(r)
              : null;
      return typeof value === 'number'
        ? [
            {
              postId: r.postId,
              integrationId: r.integrationId,
              metric: r.metric!,
              value,
              tags: tagsOf(r.postId).map((id) => names.get(id)!),
            },
          ]
        : [];
    });
    // one post on three channels is one slot in the calendar
    let slots = new Set(upcoming.map((p) => p.group)).size;
    const booked = slots > 0;
    if (!booked) {
      const since = dayjs(now).subtract(PLAN_DAYS, 'day').toDate();
      slots = new Set(
        published.filter((p) => p.publishDate >= since).map((p) => p.content)
      ).size;
    }
    return {
      ...audienceFit(fitPosts, tags.map((t) => t.name), slots),
      slotsFrom: booked ? ('booked' as const) : ('recent' as const),
      tags,
      recent: published.slice(0, 30).map((p) => ({
        postId: p.id,
        content: String(p.content || '').replace(/<[^>]*>/g, ' ').slice(0, 100),
        publishDate: p.publishDate,
        tagIds: tagsOf(p.id),
      })),
    };
  }

  // Tags on a published post; both the post and every tag must be ours.
  async setTags(organizationId: string, postId: string, tagIds: string[]) {
    const post = await this._post.model.post.findFirst({
      where: { id: postId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!post) {
      throw new HttpException({ code: 'post_not_found' }, 404);
    }
    const unique = [...new Set(tagIds)];
    const owned = await this._tags.model.tags.findMany({
      where: { orgId: organizationId, deletedAt: null, id: { in: unique } },
      select: { id: true },
    });
    if (owned.length !== unique.length) {
      throw new HttpException({ code: 'tag_not_found' }, 404);
    }
    await this._tagsPosts.model.tagsPosts.deleteMany({ where: { postId } });
    for (const tagId of unique) {
      await this._tagsPosts.model.tagsPosts.create({ data: { postId, tagId } });
    }
    return { saved: true };
  }
}
