import { Injectable } from '@nestjs/common';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { PostRef } from './media.reference';

export interface LiveMedia {
  id: string;
  organizationId: string;
  name: string;
  path: string;
  thumbnail: string | null;
  fileSize: number;
  status: string;
  createdAt: Date;
  type: string;
}

const MEDIA_SELECT = {
  id: true,
  organizationId: true,
  name: true,
  path: true,
  thumbnail: true,
  fileSize: true,
  status: true,
  createdAt: true,
  type: true,
} as const;

const ci = (value: string) => ({ contains: value, mode: 'insensitive' as const });

// Every query of the media retention feature. Anything that deletes or
// rewrites is scoped by id (and organization where a user is asking); nothing
// here deletes a row, only marks it.
@Injectable()
export class MediaRetentionRepository {
  constructor(private _prisma: PrismaService) {}

  // bytes of files not yet expired or deleted
  async usedBytes(orgId: string): Promise<number> {
    const sum = await this._prisma.media.aggregate({
      where: { organizationId: orgId, deletedAt: null, expiredAt: null },
      _sum: { fileSize: true },
    });
    return Number(sum._sum.fileSize || 0);
  }

  // The library as the quota sees it. Files still being processed are left
  // out: the normalizer is writing to them.
  liveMedia(orgId: string): Promise<LiveMedia[]> {
    return this._prisma.media.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        expiredAt: null,
        status: { not: 'processing' },
      },
      select: MEDIA_SELECT,
      orderBy: { createdAt: 'asc' },
    }) as Promise<LiveMedia[]>;
  }

  mediaByIds(orgId: string, ids: string[]): Promise<LiveMedia[]> {
    return this._prisma.media.findMany({
      where: {
        organizationId: orgId,
        id: { in: ids },
        deletedAt: null,
        expiredAt: null,
      },
      select: MEDIA_SELECT,
    }) as Promise<LiveMedia[]>;
  }

  // Posts that are not deleted, newest first by id so a page never repeats
  async orgPostRefs(orgId: string): Promise<PostRef[]> {
    const out: PostRef[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this._prisma.post.findMany({
        where: { organizationId: orgId, deletedAt: null },
        select: {
          id: true,
          state: true,
          image: true,
          content: true,
          updatedAt: true,
          publishDate: true,
          intervalInDays: true,
        },
        orderBy: { id: 'asc' },
        take: 2000,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      out.push(...(page as PostRef[]));
      if (page.length < 2000) {
        return out;
      }
      cursor = page[page.length - 1].id;
    }
  }

  // Free text that can hold a file name, and media rows pointed at by id
  async orgOtherRefs(orgId: string) {
    const [sets, signatures, autoPosts, users, agencies, oauth, clips] =
      await Promise.all([
        this._prisma.sets.findMany({
          where: { organizationId: orgId },
          select: { content: true },
        }),
        this._prisma.signatures.findMany({
          where: { organizationId: orgId },
          select: { content: true },
        }),
        this._prisma.autoPost.findMany({
          where: { organizationId: orgId, deletedAt: null },
          select: { content: true },
        }),
        this._prisma.user.findMany({
          where: {
            pictureId: { not: null },
            organizations: { some: { organizationId: orgId } },
          },
          select: { pictureId: true },
        }),
        this._prisma.socialMediaAgency.findMany({
          where: { logoId: { not: null }, deletedAt: null },
          select: { logoId: true },
        }),
        this._prisma.oAuthApp.findMany({
          where: { organizationId: orgId, pictureId: { not: null } },
          select: { pictureId: true },
        }),
        this._prisma.clippingClip.findMany({
          where: {
            mediaId: { not: null },
            clipping: { organizationId: orgId, deletedAt: null },
          },
          select: { mediaId: true },
        }),
      ]);
    return {
      texts: [
        ...sets.map((r) => r.content),
        ...signatures.map((r) => r.content),
        ...autoPosts.map((r) => r.content),
      ],
      mediaIds: [
        ...users.map((r) => r.pictureId),
        ...agencies.map((r) => r.logoId),
        ...oauth.map((r) => r.pictureId),
        ...clips.map((r) => r.mediaId),
      ].filter((id): id is string => !!id),
    };
  }

  // The just-in-time check right before a file is physically removed, across
  // ALL workspaces and straight from the database (not from a list built
  // earlier): does anything that still needs this file point at it?
  async blockingReference(
    key: string,
    mediaId: string
  ): Promise<'scheduled' | 'other' | null> {
    const scheduled = await this._prisma.post.findFirst({
      where: {
        deletedAt: null,
        OR: [{ image: ci(key) }, { content: ci(key) }],
        AND: [
          {
            OR: [
              { state: { in: ['QUEUE', 'DRAFT'] } },
              { intervalInDays: { not: null } },
            ],
          },
        ],
      },
      select: { id: true },
    });
    if (scheduled) {
      return 'scheduled';
    }
    const [set, signature, autoPost, user, agency, oauth, clip] =
      await Promise.all([
        this._prisma.sets.findFirst({
          where: { content: ci(key) },
          select: { id: true },
        }),
        this._prisma.signatures.findFirst({
          where: { content: ci(key) },
          select: { id: true },
        }),
        this._prisma.autoPost.findFirst({
          where: { deletedAt: null, content: ci(key) },
          select: { id: true },
        }),
        this._prisma.user.findFirst({
          where: { pictureId: mediaId },
          select: { id: true },
        }),
        this._prisma.socialMediaAgency.findFirst({
          where: { logoId: mediaId },
          select: { id: true },
        }),
        this._prisma.oAuthApp.findFirst({
          where: { pictureId: mediaId },
          select: { id: true },
        }),
        this._prisma.clippingClip.findFirst({
          where: { mediaId, clipping: { deletedAt: null } },
          select: { id: true },
        }),
      ]);
    return set || signature || autoPost || user || agency || oauth || clip
      ? 'other'
      : null;
  }

  // another live media row (any workspace) sharing the same stored file
  countOtherMediaUsingFile(path: string, exceptId: string) {
    return this._prisma.media.count({
      where: {
        id: { not: exceptId },
        fileRemovedAt: null,
        OR: [{ path }, { thumbnail: path }],
      },
    });
  }

  // For the orphan sweep: is this file name mentioned anywhere at all?
  async referencedAnywhere(key: string): Promise<boolean> {
    const probes = await Promise.all([
      this._prisma.media.count({
        where: { OR: [{ path: ci(key) }, { thumbnail: ci(key) }] },
      }),
      this._prisma.post.count({
        where: { OR: [{ image: ci(key) }, { content: ci(key) }] },
      }),
      this._prisma.integration.count({ where: { picture: ci(key) } }),
      this._prisma.mentions.count({ where: { image: ci(key) } }),
      this._prisma.sets.count({ where: { content: ci(key) } }),
      this._prisma.signatures.count({ where: { content: ci(key) } }),
      this._prisma.autoPost.count({ where: { content: ci(key) } }),
      this._prisma.clippingClip.count({
        where: { OR: [{ path: ci(key) }, { thumbnail: ci(key) }] },
      }),
      this._prisma.clipping.count({ where: { thumbnail: ci(key) } }),
      this._prisma.comments.count({ where: { content: ci(key) } }),
      this._prisma.messages.count({ where: { content: ci(key) } }),
      this._prisma.notifications.count({ where: { content: ci(key) } }),
      this._prisma.popularPosts.count({ where: { content: ci(key) } }),
    ]);
    return probes.some((n) => n > 0);
  }

  // workspaces that have media rows, in id order, for the daily run
  async orgIdsWithMedia(afterId: string | undefined, take: number) {
    const rows = await this._prisma.media.findMany({
      where: {
        deletedAt: null,
        expiredAt: null,
        ...(afterId ? { organizationId: { gt: afterId } } : {}),
      },
      distinct: ['organizationId'],
      select: { organizationId: true },
      orderBy: { organizationId: 'asc' },
      take,
    });
    return rows.map((r) => r.organizationId);
  }

  // Rows whose file the user deleted or the worker expired but whose file is
  // not confirmed gone: retried until it is. Includes rows soft-deleted
  // before this feature existed (Postiz only set deletedAt).
  pendingRemoval(take: number): Promise<LiveMedia[]> {
    return this._prisma.media.findMany({
      where: {
        fileRemovedAt: null,
        OR: [{ deletedAt: { not: null } }, { expiredAt: { not: null } }],
        status: { not: 'processing' },
      },
      select: MEDIA_SELECT,
      orderBy: { updatedAt: 'asc' },
      take,
    }) as Promise<LiveMedia[]>;
  }

  // sizes the upload did not record (fileSize 0)
  needSizes(take: number): Promise<LiveMedia[]> {
    return this._prisma.media.findMany({
      where: {
        fileSize: 0,
        deletedAt: null,
        expiredAt: null,
        status: 'ready',
      },
      select: MEDIA_SELECT,
      orderBy: { createdAt: 'asc' },
      take,
    }) as Promise<LiveMedia[]>;
  }

  setSize(id: string, fileSize: number) {
    return this._prisma.media.update({
      where: { id },
      data: { fileSize: Math.min(fileSize, 2147483647) },
      select: { id: true },
    });
  }

  markExpired(id: string, now: Date, thumbnail: string | null) {
    return this._prisma.media.update({
      where: { id },
      data: {
        expiredAt: now,
        ...(thumbnail ? { thumbnail } : {}),
      },
      select: { id: true },
    });
  }

  // the stored file is gone; a user delete also hides the row
  markFileRemoved(id: string, now: Date, hide: boolean) {
    return this._prisma.media.update({
      where: { id },
      data: {
        fileRemovedAt: now,
        ...(hide ? { deletedAt: now } : {}),
      },
      select: { id: true },
    });
  }

  // a user delete whose file removal failed: hidden and counted out of the
  // quota now, file removed by the worker later
  markHidden(id: string, now: Date) {
    return this._prisma.media.update({
      where: { id },
      data: { deletedAt: now },
      select: { id: true },
    });
  }

  // updatedAt is passed back unchanged: it is the "last published use" clock
  // of the post's OTHER media, which this rewrite must not restart
  updatePostImage(postId: string, imageJson: string, keepUpdatedAt: Date) {
    return this._prisma.post.update({
      where: { id: postId },
      data: { image: imageJson, updatedAt: keepUpdatedAt },
      select: { id: true },
    });
  }

  postImages(ids: string[]) {
    return this._prisma.post.findMany({
      where: { id: { in: ids } },
      select: { id: true, image: true, updatedAt: true },
    });
  }
}
