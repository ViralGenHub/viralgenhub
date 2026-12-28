import { createHash } from 'crypto';
import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { CommentItem, Integration } from '@prisma/client';
import { CommentsRepository, CommentPost } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import {
  likeComment,
  listComments,
  PlatformContext,
  PlatformError,
  RemoteComment,
  replyToComment,
  safeMessage,
  supportsComments,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.platform';
import {
  classifyComment,
  CommentCategory,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.rules';
import { isStorySettings } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcome.metrics';
import { recordYoutubeUsage } from '@gitroom/nestjs-libraries/integrations/social/youtube.quota';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

export const RETENTION_DAYS = 30;
export const POST_WINDOW_DAYS = 90;
export const POSTS_PER_SYNC = 25;
export const SYNC_COOLDOWN_MS = 60000;
export const MAX_REPLY_LENGTH = 1000;
// a reply still PENDING after this is taken to have been lost, not on its way
export const PENDING_STALE_MS = 10 * 60000;
// how long our own reply is kept while the platform does not list it yet
export const LISTING_LAG_MS = 60 * 60000;

export const retentionCutoff = (now = new Date()) =>
  dayjs(now).subtract(RETENTION_DAYS, 'day').toDate();

export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export const authorKeyOf = (organizationId: string, authorId: string | null) =>
  authorId ? hash(`${organizationId}:${authorId}`) : null;

export const plainText = (html: string | null | undefined) =>
  String(html || '')
    .replace(/<\/p>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

export interface SyncedPost {
  warning: string | null;
  truncated: boolean;
}

@Injectable()
export class CommentsService {
  private _lastSync = new Map<string, number>();

  constructor(
    private _repository: CommentsRepository,
    private _integrationService: IntegrationService,
    private _refreshIntegrationService: RefreshIntegrationService
  ) {}

  channels(organizationId: string) {
    return this._repository.listChannels(organizationId);
  }

  // The channel must belong to the caller's organization and still be usable.
  async channel(organizationId: string, integrationId: string): Promise<Integration> {
    const integration = await this._integrationService.getIntegrationById(
      organizationId,
      integrationId
    );
    if (
      !integration ||
      integration.organizationId !== organizationId ||
      integration.deletedAt ||
      integration.disabled ||
      !supportsComments(integration.providerIdentifier)
    ) {
      throw new HttpException({ code: 'channel_not_found' }, 404);
    }
    return integration as Integration;
  }

  async context(integration: Integration): Promise<PlatformContext> {
    let token = integration.token;
    if (
      integration.tokenExpiration &&
      dayjs(integration.tokenExpiration).isBefore(dayjs())
    ) {
      const refreshed = await this._refreshIntegrationService.refresh(integration);
      if (!refreshed || !refreshed.accessToken) {
        throw new PlatformError('The channel needs to be reconnected', 401);
      }
      token = refreshed.accessToken;
    }
    return {
      provider: integration.providerIdentifier as PlatformContext['provider'],
      // every read of YouTube comments costs shared daily quota
      onQuota: async (units: number) => {
        if (ioRedis) {
          await recordYoutubeUsage(ioRedis as any, integration.organizationId, {
            units,
          });
        }
      },
      token,
      ownId: integration.internalId,
      ownHandle: integration.profile,
    };
  }

  // Reads one post's comments and brings our short-lived copy up to date.
  async syncPost(
    ctx: PlatformContext,
    integration: Integration,
    post: CommentPost,
    now = new Date()
  ): Promise<SyncedPost> {
    const list = await listComments(ctx, post.releaseId!);
    const organizationId = integration.organizationId;
    const cutoff = retentionCutoff(now);
    const existing = await this._repository.itemsForPost(
      organizationId,
      integration.id,
      post.id
    );
    const byExternal = new Map(existing.map((e) => [e.externalId, e]));
    const seen = new Set<string>();
    for (const remote of list.comments) {
      seen.add(remote.externalId);
      if (!(remote.createdAt >= cutoff)) {
        continue;
      }
      await this.saveRemote(
        organizationId,
        integration.id,
        post.id,
        remote,
        byExternal.get(remote.externalId)
      );
    }
    if (!list.truncated) {
      // deleted on the platform means deleted here
      const gone = existing
        .filter((e) => !seen.has(e.externalId))
        .filter(
          (e) =>
            !(e.isOurs && now.getTime() - e.createdAt.getTime() < LISTING_LAG_MS)
        )
        .map((e) => e.id);
      if (gone.length) {
        await this._repository.deleteItems(organizationId, gone);
      }
    }
    return { warning: list.warning, truncated: list.truncated };
  }

  private async saveRemote(
    organizationId: string,
    integrationId: string,
    postId: string,
    remote: RemoteComment,
    existing?: CommentItem
  ) {
    const text = remote.text.slice(0, 4000);
    const category: CommentCategory = remote.isOurs ? 'other' : classifyComment(text);
    const fields = {
      text,
      authorName: remote.authorName ? remote.authorName.slice(0, 100) : null,
      authorKey: authorKeyOf(organizationId, remote.authorId),
      isOurs: remote.isOurs,
    };
    if (!existing) {
      await this._repository.createItem({
        organizationId,
        integrationId,
        postId,
        externalId: remote.externalId,
        threadId: remote.threadId,
        commentedAt: remote.createdAt,
        autoCheckedAt: null,
        liked: remote.liked,
        category,
        ...fields,
      });
      return;
    }
    const edited = existing.text !== text;
    await this._repository.updateItem(organizationId, existing.id, {
      ...fields,
      liked: existing.liked || remote.liked,
      // an edited comment is sorted again and its old draft thrown away
      ...(edited
        ? { category, translation: null, suggestion: null, suggestionNote: null, aiFailures: 0 }
        : {}),
    });
  }

  async sync(organizationId: string, integrationId: string, now = new Date()) {
    const integration = await this.channel(organizationId, integrationId);
    const last = this._lastSync.get(integration.id) || 0;
    if (now.getTime() - last < SYNC_COOLDOWN_MS) {
      return { synced: false, reason: 'just_synced' };
    }
    this._lastSync.set(integration.id, now.getTime());
    const posts = await this._repository.recentPosts(
      organizationId,
      integration.id,
      dayjs(now).subtract(POST_WINDOW_DAYS, 'day').toDate(),
      POSTS_PER_SYNC
    );
    let warning: string | null = null;
    let count = 0;
    try {
      const ctx = await this.context(integration);
      for (const post of posts) {
        if (isStorySettings(post.settings)) {
          continue;
        }
        const result = await this.syncPost(ctx, integration, post, now);
        warning = warning || result.warning;
        count++;
        if (result.warning) {
          break;
        }
      }
    } catch (e) {
      await this.platformTrouble(integration, safeMessage((e as Error).message));
      return { synced: false, reason: 'platform_error', message: safeMessage((e as Error).message) };
    }
    if (warning) {
      await this.platformTrouble(integration, warning);
    }
    return { synced: true, posts: count, warning };
  }

  // The first platform error or warning turns automatic replies off for the
  // channel. A person turns them on again.
  async platformTrouble(integration: Integration, reason: string) {
    await this._repository.stopChannel(
      integration.organizationId,
      integration.id,
      reason.slice(0, 200)
    );
  }

  async inbox(
    organizationId: string,
    query: { integrationId?: string; category?: string },
    now = new Date()
  ) {
    const items = await this._repository.listItems(
      organizationId,
      retentionCutoff(now),
      query.integrationId
    );
    const channels = new Map(
      (await this.channels(organizationId)).map((c) => [c.id, c])
    );
    const posts = new Map(
      (
        await this._repository.postsByIds(organizationId, [
          ...new Set(items.map((i) => i.postId)),
        ])
      ).map((p) => [p.id, p])
    );
    const grouped = new Map<string, CommentItem[]>();
    for (const item of items) {
      const key = `${item.integrationId}:${item.threadId}`;
      grouped.set(key, [...(grouped.get(key) || []), item]);
    }
    const threads = [...grouped.values()]
      .filter((list) => channels.has(list[0].integrationId))
      .map((list) => {
        const comments = [...list].sort(
          (a, b) => a.commentedAt.getTime() - b.commentedAt.getTime()
        );
        const theirs = comments.filter((c) => !c.isOurs);
        const latest = theirs[theirs.length - 1];
        const post = posts.get(list[0].postId);
        return {
          threadId: list[0].threadId,
          channel: channels.get(list[0].integrationId)!,
          post: post
            ? {
                id: post.id,
                content: plainText(post.content).slice(0, 200),
                releaseURL: post.releaseURL,
              }
            : null,
          category: (latest?.category || 'other') as CommentCategory,
          answered:
            !latest ||
            comments.some((c) => c.isOurs && c.commentedAt >= latest.commentedAt),
          latestAt: comments[comments.length - 1].commentedAt,
          comments: comments.map((c) => ({
            id: c.id,
            authorName: c.authorName,
            text: c.text,
            isOurs: c.isOurs,
            category: c.category,
            liked: c.liked,
            commentedAt: c.commentedAt,
            translation: c.translation,
            suggestion: c.suggestion,
            suggestionNote: c.suggestionNote,
          })),
        };
      })
      .filter((t) => !query.category || t.category === query.category)
      .sort((a, b) => b.latestAt.getTime() - a.latestAt.getTime());
    return { threads };
  }

  async item(organizationId: string, id: string) {
    const item = await this._repository.findItem(organizationId, id);
    if (!item || item.organizationId !== organizationId || item.isOurs) {
      throw new HttpException({ code: 'comment_not_found' }, 404);
    }
    return item;
  }

  // The unique key for the next reply to a comment. A comment that already has
  // one (sent or on its way) takes another only when a person confirms it; two
  // racing sends compute the same key, so only one gets in.
  private async replyKey(
    integrationId: string,
    targetId: string,
    confirmed: boolean
  ) {
    const prior = await this._repository.repliesTo(integrationId, targetId);
    if (prior.length && !confirmed) {
      throw new HttpException({ code: 'already_replied' }, 409);
    }
    const fresh = Date.now() - PENDING_STALE_MS;
    if (prior.some((p) => p.status === 'PENDING' && p.createdAt.getTime() > fresh)) {
      throw new HttpException({ code: 'reply_in_progress' }, 409);
    }
    const numbers = prior.map((p) =>
      p.dedupeKey?.startsWith('reply:') ? Number(p.dedupeKey.split(':').pop()) : 0
    );
    const next = prior.length ? Math.max(...numbers) + 1 : 0;
    return `reply:${integrationId}:${targetId}:${next}`;
  }

  // Sends one reply or like and logs it. The log row is written first with a
  // unique key, so the same one can never go out twice.
  async send(params: {
    ctx: PlatformContext;
    integration: Integration;
    item: CommentItem;
    kind: 'reply' | 'like';
    mode: 'manual' | 'auto';
    // likes only: replies are keyed by the comment they answer
    dedupeKey?: string;
    // a person asked for a further reply to an answered comment
    confirm?: boolean;
    text?: string;
    userId?: string;
  }) {
    const { ctx, integration, item, kind, mode, text } = params;
    const dedupeKey =
      kind === 'reply'
        ? await this.replyKey(
            integration.id,
            item.externalId,
            mode === 'manual' && !!params.confirm
          )
        : params.dedupeKey!;
    let log: { id: string };
    try {
      log = await this._repository.createSend({
        organizationId: integration.organizationId,
        integrationId: integration.id,
        postId: item.postId,
        targetId: item.externalId,
        authorKey: item.authorKey,
        kind,
        mode,
        status: 'PENDING',
        text: text || null,
        userId: params.userId || null,
        dedupeKey,
      });
    } catch (e) {
      if ((e as any)?.code === 'P2002') {
        throw new HttpException(
          { code: kind === 'reply' ? 'already_replied' : 'already_sent' },
          409
        );
      }
      throw e;
    }
    let result: { value: any; warning: string | null };
    try {
      result =
        kind === 'like'
          ? await likeComment(ctx, item.externalId)
          : await replyToComment(ctx, item.threadId, text!);
    } catch (e) {
      const message = safeMessage((e as Error).message);
      await this._repository.updateSend(log.id, {
        status: 'FAILED',
        error: message,
        dedupeKey: null,
      });
      await this.platformTrouble(integration, message);
      throw new HttpException({ code: 'platform_error', message }, 424);
    }
    await this._repository.updateSend(log.id, { status: 'SENT' });
    if (kind === 'reply') {
      await this._repository.createItem({
        organizationId: integration.organizationId,
        integrationId: integration.id,
        postId: item.postId,
        externalId: String(result.value),
        threadId: item.threadId,
        isOurs: true,
        category: 'other',
        text: text!,
        commentedAt: new Date(),
      });
      await this._repository.updateItem(integration.organizationId, item.id, {
        suggestion: null,
        suggestionNote: null,
      });
      if (ctx.provider === 'youtube' && ioRedis) {
        // comments.insert costs 50 units of the shared daily quota
        await recordYoutubeUsage(ioRedis as any, integration.organizationId, {
          units: 50,
        });
      }
    } else {
      await this._repository.updateItem(integration.organizationId, item.id, {
        liked: true,
      });
    }
    if (result.warning) {
      await this.platformTrouble(integration, result.warning);
    }
    return { sent: true, warning: result.warning };
  }

  private async contextOrFail(integration: Integration) {
    try {
      return await this.context(integration);
    } catch (e) {
      throw new HttpException(
        { code: 'platform_error', message: safeMessage((e as Error).message) },
        // not 502: the proxy in front swaps a 502 for its own page and the reason is lost
        424
      );
    }
  }

  async reply(
    organizationId: string,
    userId: string,
    id: string,
    raw: string,
    confirm = false
  ) {
    const item = await this.item(organizationId, id);
    const integration = await this.channel(organizationId, item.integrationId);
    const text = String(raw || '').trim();
    if (!text || text.length > MAX_REPLY_LENGTH) {
      throw new HttpException({ code: 'reply_length' }, 400);
    }
    return this.send({
      ctx: await this.contextOrFail(integration),
      integration,
      item,
      kind: 'reply',
      mode: 'manual',
      text,
      userId,
      confirm,
    });
  }

  async like(organizationId: string, userId: string, id: string) {
    const item = await this.item(organizationId, id);
    const integration = await this.channel(organizationId, item.integrationId);
    if (integration.providerIdentifier !== 'facebook') {
      throw new HttpException({ code: 'like_not_supported' }, 400);
    }
    // the rules are applied again: a stored category is never the only check
    if (
      item.category === 'sensitive' ||
      classifyComment(item.text) === 'sensitive'
    ) {
      throw new HttpException({ code: 'like_sensitive' }, 409);
    }
    return this.send({
      ctx: await this.contextOrFail(integration),
      integration,
      item,
      kind: 'like',
      mode: 'manual',
      userId,
      dedupeKey: `like:${integration.id}:${item.externalId}`,
    });
  }

  purge(now = new Date()) {
    return this._repository.purge(retentionCutoff(now));
  }
}
