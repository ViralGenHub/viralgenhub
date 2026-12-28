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
    private _usage: PrismaRepository<'commentUsage'>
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
