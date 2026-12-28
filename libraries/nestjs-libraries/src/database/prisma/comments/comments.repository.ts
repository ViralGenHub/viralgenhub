import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { COMMENT_PROVIDERS } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.platform';

// Every method that takes an id from a request also takes the organization.
const channelSelect = {
  id: true,
  name: true,
  picture: true,
  providerIdentifier: true,
} as const;

const postSelect = {
  id: true,
  integrationId: true,
  releaseId: true,
  releaseURL: true,
  title: true,
  content: true,
  settings: true,
  publishDate: true,
} as const;

export type CommentPost = Prisma.PostGetPayload<{ select: typeof postSelect }>;

@Injectable()
export class CommentsRepository {
  constructor(
    private _item: PrismaRepository<'commentItem'>,
    private _send: PrismaRepository<'commentSend'>,
    private _post: PrismaRepository<'post'>,
    private _integration: PrismaRepository<'integration'>,
    private _usage: PrismaRepository<'commentUsage'>,
    private _channel: PrismaRepository<'commentChannel'>,
    private _organization: PrismaRepository<'organization'>
  ) {}

  listChannels(organizationId: string) {
    return this._integration.model.integration.findMany({
      where: {
        organizationId,
        deletedAt: null,
        disabled: false,
        inBetweenSteps: false,
        providerIdentifier: { in: [...COMMENT_PROVIDERS] },
      },
      select: channelSelect,
      orderBy: { name: 'asc' },
    });
  }

  recentPosts(organizationId: string, integrationId: string, since: Date, take: number) {
    return this._post.model.post.findMany({
      where: {
        organizationId,
        integrationId,
        state: 'PUBLISHED',
        deletedAt: null,
        parentPostId: null,
        releaseId: { not: null, notIn: ['missing'] },
        publishDate: { gte: since },
      },
      orderBy: { publishDate: 'desc' },
      take,
      select: postSelect,
    });
  }

  postsByIds(organizationId: string, ids: string[]) {
    return this._post.model.post.findMany({
      where: { organizationId, id: { in: ids } },
      select: postSelect,
    });
  }

  itemsForPost(organizationId: string, integrationId: string, postId: string) {
    return this._item.model.commentItem.findMany({
      where: { organizationId, integrationId, postId },
    });
  }

  findItem(organizationId: string, id: string) {
    return this._item.model.commentItem.findFirst({
      where: { id, organizationId },
    });
  }

  listItems(organizationId: string, since: Date, integrationId?: string) {
    return this._item.model.commentItem.findMany({
      where: {
        organizationId,
        commentedAt: { gte: since },
        ...(integrationId ? { integrationId } : {}),
      },
      orderBy: { commentedAt: 'desc' },
      take: 1000,
    });
  }

  createItem(data: Prisma.CommentItemUncheckedCreateInput) {
    return this._item.model.commentItem.upsert({
      where: {
        integrationId_externalId: {
          integrationId: data.integrationId,
          externalId: data.externalId,
        },
      },
      create: data,
      update: {},
    });
  }

  updateItem(
    organizationId: string,
    id: string,
    data: Prisma.CommentItemUncheckedUpdateManyInput
  ) {
    return this._item.model.commentItem.updateMany({
      where: { id, organizationId },
      data,
    });
  }

  deleteItems(organizationId: string, ids: string[]) {
    return this._item.model.commentItem.deleteMany({
      where: { organizationId, id: { in: ids } },
    });
  }

  createSend(data: Prisma.CommentSendUncheckedCreateInput) {
    return this._send.model.commentSend.create({ data });
  }

  updateSend(id: string, data: Prisma.CommentSendUncheckedUpdateInput) {
    return this._send.model.commentSend.update({ where: { id }, data });
  }

  async recentReplyTexts(integrationId: string) {
    const rows = await this._send.model.commentSend.findMany({
      where: { integrationId, kind: 'reply', status: 'SENT', text: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { text: true },
    });
    return rows.map((r) => r.text!);
  }

  // One suggestion out of the month's allowance. The count only goes up while
  // it is under the limit, so two requests cannot both take the last one.
  async reserveSuggestion(organizationId: string, month: string, limit: number) {
    if (!(limit > 0)) {
      return false;
    }
    const where = { organizationId_month: { organizationId, month } };
    await this._usage.model.commentUsage.upsert({
      where,
      create: { organizationId, month, used: 0 },
      update: {},
    });
    const taken = await this._usage.model.commentUsage.updateMany({
      where: { organizationId, month, used: { lt: limit } },
      data: { used: { increment: 1 } },
    });
    return taken.count === 1;
  }

  async refundSuggestion(organizationId: string, month: string) {
    await this._usage.model.commentUsage.updateMany({
      where: { organizationId, month },
      data: { used: { increment: -1 } },
    });
  }

  // drafts that reached a person or the automatic mode
  async countDelivered(organizationId: string, month: string) {
    await this._usage.model.commentUsage.updateMany({
      where: { organizationId, month },
      data: { delivered: { increment: 1 } },
    });
  }

  async delivered(organizationId: string, month: string) {
    const row = await this._usage.model.commentUsage.findFirst({
      where: { organizationId, month },
    });
    return row?.delivered || 0;
  }

  async organizationPlan(organizationId: string) {
    return this._organization.model.organization.findFirst({
      where: { id: organizationId },
      select: {
        id: true,
        subscription: { select: { subscriptionTier: true, deletedAt: true } },
      },
    });
  }

  channelSettings(organizationId: string) {
    return this._channel.model.commentChannel.findMany({ where: { organizationId } });
  }

  channelSetting(organizationId: string, integrationId: string) {
    return this._channel.model.commentChannel.findFirst({
      where: { organizationId, integrationId },
    });
  }

  enabledChannels() {
    return this._channel.model.commentChannel.findMany({ where: { autoEnabled: true } });
  }

  saveChannelSetting(
    organizationId: string,
    integrationId: string,
    data: {
      autoEnabled: boolean;
      hitMode: boolean;
      enabledAt?: Date | null;
      stoppedReason?: string | null;
      stoppedAt?: Date | null;
    }
  ) {
    return this._channel.model.commentChannel.upsert({
      where: { integrationId },
      create: { organizationId, integrationId, ...data },
      update: data,
    });
  }

  allChannelsOff(organizationId: string) {
    return this._channel.model.commentChannel.updateMany({
      where: { organizationId },
      data: { autoEnabled: false },
    });
  }

  stopChannel(organizationId: string, integrationId: string, reason: string) {
    return this._channel.model.commentChannel.updateMany({
      where: { organizationId, integrationId, autoEnabled: true },
      data: { autoEnabled: false, stoppedReason: reason, stoppedAt: new Date() },
    });
  }

  sendLog(organizationId: string, take: number) {
    return this._send.model.commentSend.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  // PENDING counts too: a reply on its way must not be overtaken
  repliesSince(integrationId: string, since: Date) {
    return this._send.model.commentSend.findMany({
      where: {
        integrationId,
        kind: 'reply',
        status: { in: ['SENT', 'PENDING'] },
        createdAt: { gte: since },
      },
      select: { createdAt: true, postId: true, authorKey: true },
    });
  }

  // PENDING or SENT replies to one comment
  repliesTo(integrationId: string, targetId: string) {
    return this._send.model.commentSend.findMany({
      where: {
        integrationId,
        targetId,
        kind: 'reply',
        status: { in: ['SENT', 'PENDING'] },
      },
      select: { status: true, createdAt: true, dedupeKey: true },
    });
  }

  repliesOnPost(integrationId: string, postId: string) {
    return this._send.model.commentSend.count({
      where: {
        integrationId,
        postId,
        kind: 'reply',
        status: { in: ['SENT', 'PENDING'] },
      },
    });
  }

  // One automatic run per channel at a time, across processes. The update is a
  // single statement, so only one caller can get it.
  async lockChannel(
    integrationId: string,
    token: string,
    now: Date,
    until: Date
  ) {
    const taken = await this._channel.model.commentChannel.updateMany({
      where: {
        integrationId,
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      data: { lockToken: token, lockedUntil: until },
    });
    return taken.count === 1;
  }

  // false when the lock was lost to another run
  async keepLock(integrationId: string, token: string, until: Date) {
    const kept = await this._channel.model.commentChannel.updateMany({
      where: { integrationId, lockToken: token },
      data: { lockedUntil: until },
    });
    return kept.count === 1;
  }

  unlockChannel(integrationId: string, token: string) {
    return this._channel.model.commentChannel.updateMany({
      where: { integrationId, lockToken: token },
      data: { lockToken: null, lockedUntil: null },
    });
  }

  // no `take`: comments waiting on a temporary limit must not hide newer ones
  autoCandidates(organizationId: string, integrationId: string, since: Date) {
    return this._item.model.commentItem.findMany({
      where: {
        organizationId,
        integrationId,
        isOurs: false,
        autoCheckedAt: null,
        category: { in: ['question', 'thanks'] },
        commentedAt: { gte: since },
      },
      orderBy: { commentedAt: 'asc' },
    });
  }

  // 30 days: comments are deleted outright; the send log keeps what happened
  // and when, without the words or the author.
  async purge(cutoff: Date) {
    const items = await this._item.model.commentItem.deleteMany({
      where: {
        OR: [{ commentedAt: { lt: cutoff } }, { createdAt: { lt: cutoff } }],
      },
    });
    const sends = await this._send.model.commentSend.updateMany({
      where: {
        createdAt: { lt: cutoff },
        OR: [{ text: { not: null } }, { authorKey: { not: null } }],
      },
      data: { text: null, authorKey: null },
    });
    return { items: items.count, sends: sends.count };
  }
}
