import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { CommentItem, Integration } from '@prisma/client';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import {
  CommentsService,
  plainText,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import {
  CommentModel,
  ModelCaller,
  ModelSort,
  ModelSuggestion,
  replyProblems,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.ai';
import {
  classifyComment,
  CommentCategory,
  looksLikeInstruction,
  strictestCategory,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.rules';
import { PlatformContext, safeMessage } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.platform';
import {
  BrandVoiceService,
  BrandVoiceText,
} from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.service';
import { AiBudgetError } from '@gitroom/nestjs-libraries/database/prisma/ai-spend/ai.spend.service';
import { isInHouse } from '@gitroom/nestjs-libraries/services/companion.features';
import { aiTextEnabled } from '@gitroom/nestjs-libraries/ai/ai.config';
import { isGoogleData } from '@gitroom/nestjs-libraries/ai/google.data';

export const CRITICISM_WAIT_HOURS = 4;

export type NoSuggestion =
  | 'already_answered'
  | 'viewer_answered'
  | 'wait'
  | 'spam'
  | 'sensitive'
  | 'rejected'
  | 'no_reply'
  | 'needs_person'
  | 'limit'
  | 'budget'
  | 'ai_off'
  | 'ai_platform'
  | 'ai_error';

export interface Suggestion {
  suggestion: string | null;
  reason: NoSuggestion | null;
  category: CommentCategory;
  translation: string | null;
  readyAt?: Date;
  // only meaningful to the automatic mode
  answerableFromPost?: boolean;
  modelCategory?: CommentCategory;
  language?: string | null;
  // the model failed twice on this comment: automatic runs leave it alone
  givenUp?: boolean;
}

export const MAX_AI_FAILURES = 2;

// the class of the error, never its message: that can quote the model
const errorName = (e: unknown) => {
  const name = (e as Error)?.name;
  return name && name !== 'Error' ? name : (e as object)?.constructor?.name || 'Error';
};

export const usageMonth = (now = new Date()) => now.toISOString().slice(0, 7);

@Injectable()
export class CommentSuggestService {
  constructor(
    private _commentsService: CommentsService,
    private _repository: CommentsRepository,
    private _model: CommentModel,
    private _brandService: BrandVoiceService
  ) {}

  // Rereads the thread from the platform, then applies every rule before and
  // after the model. Nothing is ever sent from here.
  async prepare(params: {
    ctx: PlatformContext;
    integration: Integration;
    itemId: string;
    monthlyLimit: number;
    now?: Date;
    // a draft nobody will read before it is sent is held to the post alone
    auto?: boolean;
  }): Promise<Suggestion & { item: CommentItem; truncated: boolean }> {
    const { ctx, integration, monthlyLimit } = params;
    const now = params.now || new Date();
    const organizationId = integration.organizationId;
    const before = await this._commentsService.item(organizationId, params.itemId);
    const [post] = await this._repository.postsByIds(organizationId, [before.postId]);
    if (!post?.releaseId) {
      throw new HttpException({ code: 'post_not_found' }, 404);
    }
    const synced = await this._commentsService.syncPost(ctx, integration, post, now);
    if (synced.warning) {
      await this._commentsService.platformTrouble(integration, synced.warning);
    }
    // deleted on the platform in the meantime = 404
    const item = await this._commentsService.item(organizationId, params.itemId);
    const thread = (
      await this._repository.itemsForPost(organizationId, integration.id, post.id)
    )
      .filter((c) => c.threadId === item.threadId)
      .sort((a, b) => a.commentedAt.getTime() - b.commentedAt.getTime());

    const rules = classifyComment(item.text);
    let category = strictestCategory(
      rules,
      (item.category as CommentCategory) || rules
    );
    const done = async (result: Partial<Suggestion>) => {
      const out: Suggestion = {
        suggestion: null,
        reason: null,
        category,
        translation: item.translation,
        ...result,
      };
      await this._repository.updateItem(organizationId, item.id, {
        category: out.category,
        translation: out.translation,
        suggestion: out.suggestion,
        suggestionNote: out.reason,
      });
      return { ...out, item, truncated: synced.truncated };
    };

    // our own log counts too: the platform listing can lag behind a reply
    if (
      thread.some((c) => c.isOurs && c.commentedAt >= item.commentedAt) ||
      (await this._repository.repliesTo(integration.id, item.externalId)).length
    ) {
      return done({ reason: 'already_answered' });
    }
    if (category === 'spam') {
      return done({ reason: 'spam' });
    }
    const readyAt = dayjs(item.commentedAt).add(CRITICISM_WAIT_HOURS, 'hour').toDate();
    const tooSoon = readyAt > now;
    if (category === 'criticism' && tooSoon) {
      return done({ reason: 'wait', readyAt });
    }
    if (isGoogleData(integration.providerIdentifier)) {
      return done({ reason: category === 'sensitive' ? 'sensitive' : 'ai_platform' });
    }
    if (!aiTextEnabled()) {
      return done({ reason: category === 'sensitive' ? 'sensitive' : 'ai_off' });
    }

    const month = usageMonth(now);
    if (!(await this._repository.reserveSuggestion(organizationId, month, monthlyLimit))) {
      return done({ reason: category === 'sensitive' ? 'sensitive' : 'limit' });
    }
    const failed = async (
      e: unknown,
      result: Partial<Suggestion> = {},
      // false when it was not the model that failed
      fromModel = true
    ) => {
      await this._repository.refundSuggestion(organizationId, month);
      const budget = e instanceof AiBudgetError;
      let givenUp = false;
      if (!budget) {
        console.warn(`comment suggestion failed: ${errorName(e)}`);
        if (fromModel) {
          const failures = (item.aiFailures || 0) + 1;
          givenUp = failures >= MAX_AI_FAILURES;
          await this._repository.updateItem(organizationId, item.id, {
            aiFailures: failures,
            ...(givenUp ? { autoCheckedAt: now } : {}),
          });
        }
      }
      return done({
        ...result,
        reason: category === 'sensitive' ? 'sensitive' : budget ? 'budget' : 'ai_error',
        ...(givenUp ? { givenUp } : {}),
      });
    };

    const postText = plainText(post.content);
    let recentReplies: string[];
    let brand: BrandVoiceText | null;
    let caller: ModelCaller;
    try {
      recentReplies = await this._repository.recentReplyTexts(integration.id);
      // the channel's own workspace, never anything from the request
      brand = await this._brandService.forPrompt(organizationId);
      caller = {
        organizationId,
        inHouse: isInHouse(await this._repository.organizationPlan(organizationId)),
      };
    } catch (e) {
      return failed(e, {}, false);
    }
    const input = {
      post: postText,
      recentReplies,
      thread: thread.map((c) => ({
        from: c.isOurs ? ('us' as const) : ('viewer' as const),
        text: c.text || '',
        ...(c.id === item.id ? { target: true } : {}),
      })),
    };

    let sorted: ModelSort;
    try {
      sorted = await this._model.sort(input, caller);
    } catch (e) {
      return failed(e);
    }

    // Facts go to the drafter only when a person will read the draft, and only
    // in English: the check that one fact backs it reads English.
    // A thread that tries to give orders gets neither our facts nor our voice.
    const orders = thread.some((c) => !c.isOurs && looksLikeInstruction(c.text));
    const facts =
      !params.auto && !orders && sorted.language?.trim().toLowerCase() === 'en'
        ? brand?.facts || []
        : [];
    const voice = orders ? '' : brand?.voice || '';
    const draftBrand =
      brand && (voice || brand.avoid.length || facts.length)
        ? { ...brand, voice, facts }
        : null;

    category = strictestCategory(category, sorted.category);
    const translation = sorted.translation?.slice(0, 1000) || null;
    let base: Partial<Suggestion> = {
      translation,
      modelCategory: sorted.category,
      language: sorted.language,
    };
    // every reason not to reply is settled before the drafting call
    const stop = () => {
      if (category === 'sensitive' || category === 'spam') {
        return done({ ...base, reason: category });
      }
      if (category === 'criticism' && tooSoon) {
        return done({ ...base, reason: 'wait', readyAt });
      }
      return null;
    };
    const early = stop();
    if (early) {
      return early;
    }
    if (sorted.answered_by_other_viewer) {
      return done({ ...base, reason: 'viewer_answered' });
    }
    if (!sorted.needs_answer) {
      return done({ ...base, reason: 'no_reply' });
    }

    let answer: ModelSuggestion;
    try {
      answer = await this._model.draft({ ...input, brand: draftBrand }, caller);
    } catch (e) {
      return failed(e, base);
    }

    category = strictestCategory(category, answer.category);
    base = {
      ...base,
      modelCategory: strictestCategory(sorted.category, answer.category),
      answerableFromPost: answer.answerable_from_post,
    };
    const late = stop();
    if (late) {
      return late;
    }
    if (!answer.reply?.trim()) {
      return done({
        ...base,
        reason: [category, sorted.category, answer.category].includes('question') ? 'needs_person' : 'no_reply',
      });
    }
    const problems = replyProblems(answer.reply, {
      known: [postText, ...thread.map((c) => c.text || '')].join('\n'),
      recentReplies,
      ...(params.auto ? { postOnly: postText } : {}),
      post: postText,
      facts,
      avoid: brand?.avoid,
    });
    if (problems.length) {
      return done({ ...base, reason: 'rejected' });
    }
    await this._repository.countDelivered(organizationId, month);
    return done({ ...base, suggestion: answer.reply.trim() });
  }

  deliveredThisMonth(organizationId: string, now = new Date()) {
    return this._repository.delivered(organizationId, usageMonth(now));
  }

  async suggest(organizationId: string, id: string, monthlyLimit: number, now = new Date()) {
    const item = await this._commentsService.item(organizationId, id);
    const integration = await this._commentsService.channel(organizationId, item.integrationId);
    try {
      const ctx = await this._commentsService.context(integration);
      const {
        item: _item,
        answerableFromPost,
        modelCategory,
        language,
        truncated,
        givenUp,
        ...out
      } = await this.prepare({ ctx, integration, itemId: id, monthlyLimit, now });
      return out;
    } catch (e) {
      if (e instanceof HttpException) {
        throw e;
      }
      const message = safeMessage((e as Error).message);
      await this._commentsService.platformTrouble(integration, message);
      throw new HttpException({ code: 'platform_error', message }, 424);
    }
  }
}
