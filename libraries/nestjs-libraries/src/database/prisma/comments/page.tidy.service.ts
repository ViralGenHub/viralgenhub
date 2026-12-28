import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import {
  listPagePosts,
  PagePost,
  PlatformContext,
  safeMessage,
  setPagePostHidden,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.platform';

export const TIDY_MIN_AGE_DAYS = 30;
export const TIDY_MIN_POSTS = 10;
export const TIDY_LOW_SHARE = 0.25;
export const TIDY_BATCH = 25;

const total = (p: PagePost) => p.reactions + p.comments + p.shares;

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// Old posts far below the Page's own middle result, each with its reasons.
export const tidyCandidates = (posts: PagePost[], now = new Date()) => {
  const limit = dayjs(now).subtract(TIDY_MIN_AGE_DAYS, 'day').toDate();
  const old = posts.filter((p) => p.createdAt < limit);
  if (old.length < TIDY_MIN_POSTS) {
    return { middle: null, candidates: [] };
  }
  const middle = median(old.map(total));
  const candidates = old
    .filter((p) => !p.hidden && middle > 0 && total(p) < middle * TIDY_LOW_SHARE)
    .sort((a, b) => total(a) - total(b) || a.createdAt.getTime() - b.createdAt.getTime())
    .slice(0, 100)
    .map((p) => ({
      id: p.id,
      message: p.message.slice(0, 140),
      url: p.url,
      createdAt: p.createdAt,
      reasons: [
        `${dayjs(now).diff(p.createdAt, 'day')} days old`,
        `${p.reactions} reactions, ${p.comments} comments, ${p.shares} shares; the Page's middle post has ${middle} in all`,
      ],
    }));
  return { middle, candidates };
};

@Injectable()
export class PageTidyService {
  constructor(
    private _commentsService: CommentsService,
    private _action: PrismaRepository<'pageTidyAction'>
  ) {}

  private async page(organizationId: string, integrationId: string) {
    const integration = await this._commentsService.channel(organizationId, integrationId);
    if (integration.providerIdentifier !== 'facebook') {
      throw new HttpException({ code: 'facebook_only' }, 400);
    }
    return integration;
  }

  private async platform<T>(
    integration: Awaited<ReturnType<PageTidyService['page']>>,
    work: (ctx: PlatformContext) => Promise<T>
  ): Promise<T> {
    try {
      return await work(await this._commentsService.context(integration));
    } catch (e) {
      if (e instanceof HttpException) {
        throw e;
      }
      const message = safeMessage((e as Error).message);
      await this._commentsService.platformTrouble(integration, message);
      throw new HttpException({ code: 'platform_error', message }, 502);
    }
  }

  private async hiddenByUs(organizationId: string, integrationId: string) {
    const rows = await this._action.model.pageTidyAction.findMany({
      where: { organizationId, integrationId, status: 'DONE' },
      orderBy: { createdAt: 'asc' },
    });
    const state = new Map<string, string>();
    rows.forEach((r) => state.set(r.externalPostId, r.action));
    return [...state].filter(([, action]) => action === 'hide').map(([id]) => id);
  }

  async check(organizationId: string, integrationId: string) {
    const integration = await this.page(organizationId, integrationId);
    const list = await this.platform(integration, listPagePosts);
    return {
      ...tidyCandidates(list.posts),
      checked: list.posts.length,
      hidden: await this.hiddenByUs(organizationId, integrationId),
      batch: TIDY_BATCH,
    };
  }

  // One approved batch. Stops at the first error or warning.
  private async change(
    organizationId: string,
    userId: string,
    integrationId: string,
    posts: { id: string; reasons: string | null }[],
    hidden: boolean
  ) {
    const integration = await this.page(organizationId, integrationId);
    const done: string[] = [];
    let stopped: string | null = null;
    await this.platform(integration, async (ctx) => {
      for (const post of posts) {
        const log = {
          organizationId,
          integrationId,
          externalPostId: post.id,
          action: hidden ? 'hide' : 'unhide',
          reasons: post.reasons,
          userId,
        };
        let result: { value: boolean; warning: string | null };
        try {
          result = await setPagePostHidden(ctx, post.id, hidden);
        } catch (e) {
          await this._action.model.pageTidyAction.create({
            data: { ...log, status: 'FAILED' },
          });
          throw e;
        }
        await this._action.model.pageTidyAction.create({
          data: { ...log, status: result.value ? 'DONE' : 'FAILED' },
        });
        if (!result.value) {
          stopped = 'The platform did not confirm the change';
          break;
        }
        done.push(post.id);
        if (result.warning) {
          stopped = result.warning;
          await this._commentsService.platformTrouble(integration, result.warning);
          break;
        }
      }
    });
    return { done, stopped };
  }

  // Only posts the check itself lists right now can be hidden.
  async hide(organizationId: string, userId: string, integrationId: string, postIds: string[]) {
    const ids = [...new Set(postIds)];
    if (!ids.length || ids.length > TIDY_BATCH) {
      throw new HttpException({ code: 'batch_size' }, 400);
    }
    const { candidates } = await this.check(organizationId, integrationId);
    const listed = new Map(candidates.map((c) => [c.id, c.reasons.join('; ')]));
    if (ids.some((id) => !listed.has(id))) {
      throw new HttpException({ code: 'not_listed' }, 400);
    }
    return this.change(
      organizationId,
      userId,
      integrationId,
      ids.map((id) => ({ id, reasons: listed.get(id)! })),
      true
    );
  }

  async unhide(organizationId: string, userId: string, integrationId: string, postIds: string[]) {
    await this.page(organizationId, integrationId);
    const ids = [...new Set(postIds)];
    const ours = new Set(await this.hiddenByUs(organizationId, integrationId));
    if (!ids.length || ids.length > TIDY_BATCH || ids.some((id) => !ours.has(id))) {
      throw new HttpException({ code: 'not_listed' }, 400);
    }
    return this.change(
      organizationId,
      userId,
      integrationId,
      ids.map((id) => ({ id, reasons: null })),
      false
    );
  }
}
