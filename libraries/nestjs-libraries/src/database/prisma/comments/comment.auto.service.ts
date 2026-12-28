import { createHash, randomUUID } from 'crypto';
import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { CommentChannel, CommentItem, Integration } from '@prisma/client';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import { CommentSuggestService } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.suggest.service';
import { capReason } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.caps';
import {
  classifyComment,
  isCriticism,
  isSensitive,
  looksLikeInstruction,
  looksNonEnglish,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.rules';
import { PlatformContext, safeMessage } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.platform';
import {
  isCompanionEnabled,
  suggestionLimit,
} from '@gitroom/nestjs-libraries/services/companion.features';
import { isStorySettings } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcome.metrics';

// Automatic replies. Two switches, both off by default: the server-wide
// COMMENT_AUTO_ENABLED=true and the opt-in of each channel. Only simple
// questions our post text answers, and thanks. Saved brand facts are not used.
export const autoAllowedOnServer = () => process.env.COMMENT_AUTO_ENABLED === 'true';

// each read of a YouTube post costs shared quota, so only recent posts
const AUTO_POST_DAYS = 14;
const AUTO_POSTS = 10;
const MAX_PER_RUN = 2;
const MAX_COMMENT_AGE_HOURS = 24;
// longer than a run takes; renewed before each send
const LOCK_MS = 30 * 60000;

// Never instant: 4 to 40 minutes, the same every time for one comment.
export const delayMinutes = (externalId: string) =>
  4 + (parseInt(createHash('sha1').update(externalId).digest('hex').slice(0, 6), 16) % 37);

const simple = (category: string) => category === 'question' || category === 'thanks';

// The reply would sit in a thread, or answer a person, that needs a human:
// any viewer comment in the thread, and anything its author wrote on the post.
export const screened = (item: CommentItem, onPost: CommentItem[]) =>
  onPost
    .filter(
      (c) =>
        !c.isOurs &&
        (c.threadId === item.threadId ||
          (!!item.authorKey && c.authorKey === item.authorKey))
    )
    .some(
      (c) =>
        c.category === 'sensitive' ||
        c.category === 'criticism' ||
        isSensitive(c.text) ||
        isCriticism(c.text) ||
        looksLikeInstruction(c.text)
    );

@Injectable()
export class CommentAutoService {
  constructor(
    private _commentsService: CommentsService,
    private _repository: CommentsRepository,
    private _suggestService: CommentSuggestService
  ) {}

  async status(organizationId: string) {
    const [channels, settings, log] = await Promise.all([
      this._commentsService.channels(organizationId),
      this._repository.channelSettings(organizationId),
      this._repository.sendLog(organizationId, 100),
    ]);
    return {
      serverEnabled: autoAllowedOnServer(),
      channels: channels.map((channel) => {
        const s = settings.find((row) => row.integrationId === channel.id);
        return {
          ...channel,
          autoEnabled: !!s?.autoEnabled,
          hitMode: !!s?.hitMode,
          stoppedReason: s?.stoppedReason || null,
          stoppedAt: s?.stoppedAt || null,
        };
      }),
      log: log.map((l) => ({
        id: l.id,
        integrationId: l.integrationId,
        kind: l.kind,
        mode: l.mode,
        status: l.status,
        text: l.text,
        error: l.error,
        createdAt: l.createdAt,
      })),
    };
  }

  async setChannel(
    organizationId: string,
    body: { integrationId: string; enabled: boolean; hitMode?: boolean },
    now = new Date()
  ) {
    const integration = await this._commentsService.channel(organizationId, body.integrationId);
    const current = await this._repository.channelSetting(organizationId, integration.id);
    await this._repository.saveChannelSetting(organizationId, integration.id, {
      autoEnabled: body.enabled,
      hitMode: !!body.hitMode,
      // only comments written after opting in are ever answered
      ...(body.enabled
        ? {
            enabledAt: current?.autoEnabled ? current.enabledAt : now,
            stoppedReason: null,
            stoppedAt: null,
          }
        : {}),
    });
    return { saved: true };
  }

  async offAll(organizationId: string) {
    await this._repository.allChannelsOff(organizationId);
    return { saved: true };
  }

  // A plan or workspace that lost the feature is opted out, so that getting it
  // back never resumes sending by itself.
  private async switchOffIneligible() {
    for (const setting of await this._repository.enabledChannels()) {
      const org = await this._repository.organizationPlan(setting.organizationId);
      if (!isCompanionEnabled('auto', org)) {
        await this._repository.stopChannel(
          setting.organizationId,
          setting.integrationId,
          'Automatic replies are no longer part of this workspace'
        );
      }
    }
  }

  async run(now = new Date()) {
    let sent = 0;
    await this.switchOffIneligible();
    if (!autoAllowedOnServer()) {
      return { sent };
    }
    for (const setting of await this._repository.enabledChannels()) {
      const token = randomUUID();
      try {
        const until = new Date(now.getTime() + LOCK_MS);
        if (!(await this._repository.lockChannel(setting.integrationId, token, now, until))) {
          continue;
        }
        try {
          sent += await this.runChannel(setting, now, token);
        } finally {
          await this._repository.unlockChannel(setting.integrationId, token);
        }
      } catch (e) {
        // never names or comment text
        console.warn(`automatic replies skipped a channel: ${safeMessage((e as Error).message)}`);
      }
    }
    return { sent };
  }

  // one look per comment: a model is not asked again every 15 minutes
  private checked(item: CommentItem, now: Date) {
    return this._repository.updateItem(item.organizationId, item.id, {
      autoCheckedAt: now,
    });
  }

  private postItems(integration: Integration, postId: string) {
    return this._repository.itemsForPost(integration.organizationId, integration.id, postId);
  }

  private async runChannel(setting: CommentChannel, now: Date, token: string) {
    const { organizationId, integrationId } = setting;
    // the plan is checked here too: a downgrade stops it without anyone's help
    const org = await this._repository.organizationPlan(organizationId);
    if (!isCompanionEnabled('auto', org)) {
      return 0;
    }
    const integration = await this._commentsService.channel(organizationId, integrationId);
    let ctx: PlatformContext;
    const truncated = new Set<string>();
    try {
      ctx = await this._commentsService.context(integration);
      const posts = await this._repository.recentPosts(
        organizationId,
        integrationId,
        dayjs(now).subtract(AUTO_POST_DAYS, 'day').toDate(),
        AUTO_POSTS
      );
      for (const post of posts) {
        if (isStorySettings(post.settings)) {
          continue;
        }
        const result = await this._commentsService.syncPost(ctx, integration, post, now);
        if (result.warning) {
          await this._commentsService.platformTrouble(integration, result.warning);
          return 0;
        }
        if (result.truncated) {
          truncated.add(post.id);
        }
      }
    } catch (e) {
      await this._commentsService.platformTrouble(integration, safeMessage((e as Error).message));
      return 0;
    }

    const candidates = await this._repository.autoCandidates(
      organizationId,
      integrationId,
      new Date(
        Math.max(
          (setting.enabledAt || now).getTime(),
          now.getTime() - MAX_COMMENT_AGE_HOURS * 3600000
        )
      )
    );
    let sent = 0;
    const byPost = new Map<string, CommentItem[]>();
    for (const item of candidates) {
      if (sent >= MAX_PER_RUN) {
        break;
      }
      // not marked: these can become answerable later
      if (
        truncated.has(item.postId) ||
        item.commentedAt.getTime() + delayMinutes(item.externalId) * 60000 > now.getTime()
      ) {
        continue;
      }
      if (!byPost.has(item.postId)) {
        byPost.set(item.postId, await this.postItems(integration, item.postId));
      }
      // never answerable: marked, so they are not looked at again
      if (
        !item.text ||
        !item.authorKey ||
        !simple(classifyComment(item.text)) ||
        looksNonEnglish(item.text) ||
        screened(item, byPost.get(item.postId)!) ||
        (await this._repository.repliesTo(integrationId, item.externalId)).length
      ) {
        await this.checked(item, now);
        continue;
      }
      const until = new Date(Date.now() + LOCK_MS);
      if (!(await this._repository.keepLock(integrationId, token, until))) {
        break;
      }
      const outcome = await this.answer(ctx!, integration, item, org, now);
      if (outcome === 'sent') {
        sent++;
      }
      if (outcome === 'stop') {
        break;
      }
      const still = await this._repository.channelSetting(organizationId, integrationId);
      if (!still?.autoEnabled) {
        break;
      }
    }
    return sent;
  }

  private async capped(integration: Integration, item: CommentItem, now: Date) {
    const thread = (
      await this._repository.itemsForPost(integration.organizationId, integration.id, item.postId)
    ).filter((c) => c.threadId === item.threadId);
    // a follow-up: they ask again after we answered them in this thread
    const followUp =
      classifyComment(item.text) === 'question' &&
      thread.some(
        (ours) =>
          ours.isOurs &&
          ours.commentedAt < item.commentedAt &&
          thread.some((theirs) => theirs.authorKey === item.authorKey && theirs.commentedAt < ours.commentedAt)
      );
    const setting = await this._repository.channelSetting(integration.organizationId, integration.id);
    const replies = await this._repository.repliesSince(
      integration.id,
      dayjs(now).subtract(24, 'hour').toDate()
    );
    return capReason(
      replies,
      {
        postId: item.postId,
        authorKey: item.authorKey,
        followUp,
        hitMode: !!setting?.hitMode,
        onPost: await this._repository.repliesOnPost(integration.id, item.postId),
      },
      now
    );
  }

  private async answer(
    ctx: PlatformContext,
    integration: Integration,
    item: CommentItem,
    org: Awaited<ReturnType<CommentsRepository['organizationPlan']>>,
    now: Date
  ): Promise<'sent' | 'skip' | 'stop'> {
    const before = await this.capped(integration, item, now);
    if (before) {
      return before === 'day' || before === 'hour' ? 'stop' : 'skip';
    }
    let draft: Awaited<ReturnType<CommentSuggestService['prepare']>>;
    try {
      draft = await this._suggestService.prepare({
        ctx,
        integration,
        itemId: item.id,
        monthlyLimit: suggestionLimit(org),
        now,
        auto: true,
      });
    } catch (e) {
      if (e instanceof HttpException) {
        // the comment or its post is gone
        await this.checked(item, now);
        return 'skip';
      }
      await this._commentsService.platformTrouble(integration, safeMessage((e as Error).message));
      return 'stop';
    }
    // failed twice and now marked: go on to the next one
    if (draft.givenUp) {
      return 'skip';
    }
    // not marked as checked: these comments are looked at again later
    if (['limit', 'budget', 'ai_off', 'ai_error'].includes(draft.reason || '')) {
      return 'stop';
    }
    if (draft.truncated) {
      return 'skip';
    }
    if (
      !draft.suggestion ||
      !simple(draft.category) ||
      !simple(draft.modelCategory || 'other') ||
      draft.category !== classifyComment(draft.item.text) ||
      // English only, and only when the model is sure of it
      draft.language?.trim().toLowerCase() !== 'en' ||
      !!draft.translation ||
      (draft.category === 'question' && !draft.answerableFromPost) ||
      // the thread was reread for the draft
      screened(draft.item, await this.postItems(integration, draft.item.postId))
    ) {
      await this.checked(item, now);
      return 'skip';
    }
    // one-click off and the limits are read again, right before sending
    const setting = await this._repository.channelSetting(integration.organizationId, integration.id);
    if (!setting?.autoEnabled || !autoAllowedOnServer()) {
      return 'stop';
    }
    if (await this.capped(integration, draft.item, now)) {
      return 'skip';
    }
    // marked before sending: an unclear outcome is never tried again
    await this.checked(item, now);
    try {
      await this._commentsService.send({
        ctx,
        integration,
        item: draft.item,
        kind: 'reply',
        mode: 'auto',
        text: draft.suggestion,
      });
    } catch (e) {
      // a platform error has already stopped the channel
      return (e as HttpException).getStatus?.() === 409 ? 'skip' : 'stop';
    }
    return 'sent';
  }
}
