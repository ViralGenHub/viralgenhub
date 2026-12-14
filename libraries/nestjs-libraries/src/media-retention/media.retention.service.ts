import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { readFile, unlink } from 'fs/promises';
import {
  LiveMedia,
  MediaRetentionRepository,
} from './media.retention.repository';
import {
  buildUsage,
  DAY_MS,
  MediaUsage,
  ORPHAN_OBJECT_MIN_AGE_MS,
  PRESET_PUBLISHED_OLDER_DAYS,
  quotaBytesFor,
  retentionMode,
  runCap,
  RetentionMode,
  UNUSED_MIN_AGE_MS,
} from './media.retention.config';
import {
  ClassifiedMedia,
  classifyMedia,
  isExpired,
  isPublishedOlderThan,
  markPostImageExpired,
  mediaKey,
  ReferenceIndex,
} from './media.reference';
import {
  MediaInUseException,
  MediaQuotaExceededException,
} from './media.messages';
import { IUploadProvider } from '@gitroom/nestjs-libraries/upload/upload.interface';
import {
  cloudUploadKey,
  localUploadFile,
} from '@gitroom/nestjs-libraries/database/prisma/account-purge/account-purge.service';

export type CleanupSelector =
  | { preset: 'published_older_7d' | 'all_published' | 'unused' }
  | { ids: string[] };

export interface CleanupPreview {
  count: number;
  bytes: number;
  // files the clean-up will not touch, with why
  blockedScheduled: number;
  blockedOther: number;
  // how many more than one request will take (the request is capped)
  remaining: number;
}

export interface Outcome {
  id: string;
  action: 'retired' | 'deleted' | 'skipped';
  bytes: number;
  why?: string;
}

export interface RunReport {
  mode: RetentionMode;
  dryRun: boolean;
  cap: number;
  expired: { due: number; done: number; bytes: number };
  pending: { due: number; done: number; bytes: number };
  sizesFilled: number;
  orphanObjects: { scanned: number; candidates: number; removed: number };
  capped: boolean;
  skipped: Record<string, number>;
  errors: string[];
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp|tiff?)$/i;
const THUMB_MAX_PIXELS = 480;
const THUMB_SOURCE_MAX_BYTES = 40 * 1024 * 1024;
// one user clean-up request never touches more than this many files
const USER_CLEANUP_CAP = 500;

// Retention, quota and clean-up of the media library (11 Dec 2026).
//
// THE SAFETY RULES, in the order they are applied to every file:
//  1. A file a queued, draft or recurring post (or a template, signature,
//     auto-post, clip or picture) points at is NEVER removed. This is checked
//     twice: from a reference index of the workspace, and again straight from
//     the database immediately before the file is deleted.
//  2. Only files inside this app's own storage (local upload dir, or its R2
//     bucket) are ever deleted; anything else is left alone.
//  3. A file another media row still uses is kept.
//  4. A published file is retired, not just deleted: the posts that show it are
//     pointed at a small thumbnail and flagged `expired`, then the original goes.
//  5. Every run is capped, and in dry-run mode (the default) deletes nothing.
@Injectable()
export class MediaRetentionService {
  private readonly _logger = new Logger(MediaRetentionService.name);
  private _storage?: IUploadProvider;

  // replaceable in tests. Lazy imports use relative paths: the build rewrites
  // @gitroom/ aliases only in top-level imports, so a lazy alias import
  // fails in the container with MODULE_NOT_FOUND (14 Dec 2026: every media
  // delete and clean-up returned 500)
  storageFactory: () => Promise<IUploadProvider> = async () => {
    const { UploadFactory } = await import(
      '../upload/upload.factory'
    );
    return UploadFactory.createStorage();
  };
  thumbnailer: (media: LiveMedia, storage: IUploadProvider) => Promise<string | null> =
    (media, storage) => this.makeThumbnail(media, storage);
  // where the orphan-object scan stopped last night, so a big bucket is
  // scanned in slices (replaceable in tests)
  orphanCursor = {
    get: async (): Promise<string | undefined> => {
      try {
        const { ioRedis } = await import(
          '../redis/redis.service'
        );
        return (await ioRedis.get('media-retention:orphan-cursor')) || undefined;
      } catch (err) {
        return undefined;
      }
    },
    set: async (value: string | undefined): Promise<void> => {
      try {
        const { ioRedis } = await import(
          '../redis/redis.service'
        );
        if (value) {
          await ioRedis.set('media-retention:orphan-cursor', value);
        } else {
          await ioRedis.del('media-retention:orphan-cursor');
        }
      } catch (err) {
        // the scan starts from the beginning next time
      }
    },
  };

  constructor(private _repository: MediaRetentionRepository) {}

  private async storage() {
    return (this._storage ||= await this.storageFactory());
  }

  // ---- quota -------------------------------------------------------------

  async usage(orgId: string): Promise<MediaUsage> {
    return buildUsage(
      await this._repository.usedBytes(orgId),
      quotaBytesFor({ id: orgId })
    );
  }

  // Before a transfer starts (declared size, may be 0 when unknown) and after
  // one finishes (real size). Throws the 413 the web app and the public API
  // both show.
  async assertCanStore(orgId: string, incomingBytes = 0) {
    const quota = quotaBytesFor({ id: orgId });
    const used = await this._repository.usedBytes(orgId);
    if (used >= quota || used + Math.max(0, incomingBytes) > quota) {
      throw new MediaQuotaExceededException(used, quota, incomingBytes);
    }
  }

  // ---- classification ----------------------------------------------------

  private async index(orgId: string) {
    const [posts, other] = await Promise.all([
      this._repository.orgPostRefs(orgId),
      this._repository.orgOtherRefs(orgId),
    ]);
    const index = new ReferenceIndex();
    posts.forEach((p) => index.addPost(p));
    other.texts.forEach((t) => index.addOtherText(t));
    other.mediaIds.forEach((id) => index.protectMediaId(id));
    return index;
  }

  async classifyOrg(orgId: string, media?: LiveMedia[]) {
    const rows = media || (await this._repository.liveMedia(orgId));
    const index = await this.index(orgId);
    return {
      rows: new Map(rows.map((m) => [m.id, m])),
      classes: rows.map((m) => classifyMedia(m, index)),
    };
  }

  // ---- clean-up (user) ---------------------------------------------------

  private select(
    classes: ClassifiedMedia[],
    selector: CleanupSelector,
    now: Date
  ) {
    const blocked = {
      scheduled: classes.filter(
        (c) => 'ids' in selector && selector.ids.includes(c.id) && c.kind === 'scheduled'
      ).length,
      other: classes.filter(
        (c) => 'ids' in selector && selector.ids.includes(c.id) && c.kind === 'other'
      ).length,
    };
    let picked: ClassifiedMedia[];
    if ('ids' in selector) {
      picked = classes.filter(
        (c) =>
          selector.ids.includes(c.id) &&
          (c.kind === 'published' || c.kind === 'unused')
      );
    } else if (selector.preset === 'published_older_7d') {
      picked = classes.filter((c) =>
        isPublishedOlderThan(c, now, PRESET_PUBLISHED_OLDER_DAYS)
      );
    } else if (selector.preset === 'all_published') {
      picked = classes.filter((c) => c.kind === 'published');
    } else {
      picked = classes.filter(
        (c) =>
          c.kind === 'unused' &&
          c.createdAt.getTime() + UNUSED_MIN_AGE_MS <= now.getTime()
      );
    }
    return { picked, blocked };
  }

  async previewCleanup(
    orgId: string,
    selector: CleanupSelector,
    now = new Date()
  ): Promise<CleanupPreview> {
    const { classes } = await this.classifyOrg(orgId);
    const { picked, blocked } = this.select(classes, selector, now);
    return {
      count: picked.length,
      bytes: picked.reduce((a, c) => a + c.fileSize, 0),
      blockedScheduled: blocked.scheduled,
      blockedOther: blocked.other,
      remaining: Math.max(0, picked.length - USER_CLEANUP_CAP),
    };
  }

  async cleanup(
    orgId: string,
    selector: CleanupSelector,
    now = new Date()
  ) {
    const { rows, classes } = await this.classifyOrg(orgId);
    const { picked, blocked } = this.select(classes, selector, now);
    const outcomes: Outcome[] = [];
    for (const c of picked.slice(0, USER_CLEANUP_CAP)) {
      outcomes.push(
        await this.removeOne(rows.get(c.id)!, c, 'removed', now, false)
      );
    }
    const done = outcomes.filter((o) => o.action !== 'skipped');
    return {
      deleted: done.length,
      bytes: done.reduce((a, o) => a + o.bytes, 0),
      skipped: outcomes.filter((o) => o.action === 'skipped').length,
      blockedScheduled: blocked.scheduled,
      blockedOther: blocked.other,
      remaining: Math.max(0, picked.length - USER_CLEANUP_CAP),
    };
  }

  // One file from the library's delete button: refused (409) when a post that
  // has not published still needs it
  async deleteOne(orgId: string, id: string, now = new Date()) {
    const [media] = await this._repository.mediaByIds(orgId, [id]);
    if (!media) {
      // already gone: deleting twice is not an error
      return { id, deleted: false };
    }
    if (media.status === 'processing') {
      throw new BadRequestException(
        'This file is still being processed. Try again in a few minutes.'
      );
    }
    const { classes } = await this.classifyOrg(orgId, [media]);
    const c = classes[0];
    if (c.kind === 'scheduled') {
      throw new MediaInUseException(1, 'scheduled');
    }
    if (c.kind === 'other') {
      throw new MediaInUseException(1, 'other');
    }
    const outcome = await this.removeOne(media, c, 'removed', now, false);
    if (outcome.action === 'skipped') {
      // the just-in-time check found a reference the index had not
      throw new MediaInUseException(
        1,
        outcome.why === 'other' ? 'other' : 'scheduled'
      );
    }
    return { id, deleted: true };
  }

  // ---- removal -----------------------------------------------------------

  // Retires (published) or deletes (unused) one file. `reason` is what the
  // posts will say: 'expired' (30 days) or 'removed' (the user).
  async removeOne(
    media: LiveMedia,
    c: ClassifiedMedia,
    reason: 'expired' | 'removed',
    now: Date,
    dryRun: boolean
  ): Promise<Outcome> {
    const bytes = media.fileSize || 0;
    const skip = (why: string): Outcome => ({
      id: media.id,
      action: 'skipped',
      bytes: 0,
      why,
    });

    if (c.kind === 'scheduled' || c.kind === 'other') {
      return skip(c.kind);
    }
    // rule 2: not ours, not touched (nor hidden: the user may still use the URL)
    if (!localUploadFile(media.path) && !cloudUploadKey(media.path)) {
      return skip('not-our-storage');
    }
    if (dryRun) {
      return {
        id: media.id,
        action: c.kind === 'published' ? 'retired' : 'deleted',
        bytes,
        why: 'dry-run',
      };
    }

    const key = mediaKey(media.path);
    // rule 1, second look, straight from the database
    const blocking = await this._repository.blockingReference(key, media.id);
    if (blocking) {
      return skip(blocking);
    }

    const storage = await this.storage();
    let thumbnail: string | null = null;
    if (c.kind === 'published') {
      thumbnail = media.thumbnail || (await this.thumbnailer(media, storage));
      await this.rewritePosts(c.postIds, key, thumbnail, reason);
      await this._repository.markExpired(
        media.id,
        now,
        media.thumbnail ? null : thumbnail
      );
    } else {
      // unused: hidden first so the quota drops even if the file delete fails
      await this._repository.markHidden(media.id, now);
    }

    const removed = await this.removeStoredFile(media, storage);
    if (removed) {
      await this._repository.markFileRemoved(media.id, now, true);
    }
    return {
      id: media.id,
      action: c.kind === 'published' ? 'retired' : 'deleted',
      bytes,
      why: removed ? undefined : 'file-removal-pending',
    };
  }

  // true when the file is gone (or shared and rightly kept) and the row can be
  // closed; false when it must be retried
  private async removeStoredFile(media: LiveMedia, storage: IUploadProvider) {
    // rule 3
    if (await this._repository.countOtherMediaUsingFile(media.path, media.id)) {
      return true;
    }
    try {
      const file = localUploadFile(media.path);
      if (file) {
        await unlink(file);
      } else {
        await storage.removeFile(media.path);
      }
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return true;
      }
      this._logger.error(
        `Media ${media.id}: could not remove stored file: ${
          (err as Error)?.message
        }`
      );
      return false;
    }
  }

  private async rewritePosts(
    postIds: string[],
    key: string,
    thumbnail: string | null,
    reason: 'expired' | 'removed'
  ) {
    if (!postIds.length) {
      return;
    }
    for (const post of await this._repository.postImages(postIds)) {
      const next = markPostImageExpired(post.image, key, thumbnail, reason);
      if (next.changed && next.json) {
        await this._repository.updatePostImage(
          post.id,
          next.json,
          post.updatedAt
        );
      }
    }
  }

  // A small JPEG of an image so history still renders; videos keep the poster
  // the composer stored (Media.thumbnail), none otherwise (the screens then
  // show a placeholder with the expiry note)
  async makeThumbnail(
    media: LiveMedia,
    storage: IUploadProvider
  ): Promise<string | null> {
    if (!IMAGE_EXT.test(media.path.split(/[?#]/)[0])) {
      return null;
    }
    let source: Buffer;
    const file = localUploadFile(media.path);
    if (file) {
      source = await readFile(file);
    } else if (cloudUploadKey(media.path)) {
      const res = await fetch(media.path, {
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) {
        return null;
      }
      const length = Number(res.headers.get('content-length'));
      if (length && length > THUMB_SOURCE_MAX_BYTES) {
        return null;
      }
      source = Buffer.from(await res.arrayBuffer());
    } else {
      return null;
    }
    if (source.length > THUMB_SOURCE_MAX_BYTES) {
      return null;
    }
    const { default: sharp } = await import('sharp');
    const small = await sharp(source)
      .rotate()
      .resize(THUMB_MAX_PIXELS, THUMB_MAX_PIXELS, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 70 })
      .toBuffer();
    return storage.uploadSimple(
      `data:image/jpeg;base64,${small.toString('base64')}`
    );
  }

  // ---- the daily run -----------------------------------------------------

  async runDaily(
    options: { now?: Date; mode?: RetentionMode; cap?: number } = {}
  ): Promise<RunReport> {
    const now = options.now || new Date();
    const mode = options.mode || retentionMode();
    const cap = options.cap ?? runCap();
    const dryRun = mode !== 'on';
    const report: RunReport = {
      mode,
      dryRun,
      cap,
      expired: { due: 0, done: 0, bytes: 0 },
      pending: { due: 0, done: 0, bytes: 0 },
      sizesFilled: 0,
      orphanObjects: { scanned: 0, candidates: 0, removed: 0 },
      capped: false,
      skipped: {},
      errors: [],
    };
    if (mode === 'off') {
      return report;
    }

    const budget = () => cap - report.expired.done - report.pending.done;
    const count = (kind: 'expired' | 'pending', o: Outcome, label: string) => {
      if (o.action === 'skipped') {
        report.skipped[o.why || 'unknown'] =
          (report.skipped[o.why || 'unknown'] || 0) + 1;
        return;
      }
      report[kind].done++;
      report[kind].bytes += o.bytes;
      this._logger.log(
        `${dryRun ? '[dry-run] would ' : ''}${label} media ${o.id} (${
          o.bytes
        } bytes)${o.why && o.why !== 'dry-run' ? ' ' + o.why : ''}`
      );
    };

    try {
      await this.fillSizes(report, dryRun);
    } catch (err) {
      report.errors.push(`sizes: ${(err as Error)?.message}`);
    }

    // 1. expiry of published media, workspace by workspace
    let after: string | undefined;
    outer: for (;;) {
      const orgs = await this._repository.orgIdsWithMedia(after, 50);
      if (!orgs.length) {
        break;
      }
      for (const orgId of orgs) {
        after = orgId;
        try {
          const { rows, classes } = await this.classifyOrg(orgId);
          const due = classes.filter((c) => isExpired(c, now));
          report.expired.due += due.length;
          for (const c of due) {
            if (budget() <= 0) {
              report.capped = true;
              break outer;
            }
            count(
              'expired',
              await this.removeOne(rows.get(c.id)!, c, 'expired', now, dryRun),
              'expire'
            );
          }
        } catch (err) {
          report.errors.push(`org ${orgId}: ${(err as Error)?.message}`);
        }
      }
    }

    // 2. rows already deleted or expired whose file is still there
    try {
      const pending = await this._repository.pendingRemoval(
        Math.max(1, cap - report.expired.done)
      );
      report.pending.due = pending.length;
      const byOrg = new Map<string, LiveMedia[]>();
      pending.forEach((m) =>
        byOrg.set(m.organizationId, [...(byOrg.get(m.organizationId) || []), m])
      );
      for (const [orgId, rows] of byOrg) {
        const { classes } = await this.classifyOrg(orgId, rows);
        for (const c of classes) {
          if (budget() <= 0) {
            report.capped = true;
            break;
          }
          const media = rows.find((r) => r.id === c.id)!;
          // a row the user deleted long ago may still be shown by a published
          // post: it waits for the normal 30 days like any published file
          if (c.kind === 'published' && !isExpired(c, now)) {
            continue;
          }
          count(
            'pending',
            await this.finishPending(media, c, now, dryRun),
            'remove leftover file of'
          );
        }
      }
    } catch (err) {
      report.errors.push(`pending: ${(err as Error)?.message}`);
    }

    // 3. objects in storage that no row and no post knows about
    try {
      await this.sweepOrphanObjects(report, now, dryRun, Math.max(0, budget()));
    } catch (err) {
      report.errors.push(`orphans: ${(err as Error)?.message}`);
    }

    this._logger.log(`Media retention run: ${JSON.stringify(report)}`);
    return report;
  }

  // a row that is already hidden or expired: only its file is left to remove
  private async finishPending(
    media: LiveMedia,
    c: ClassifiedMedia,
    now: Date,
    dryRun: boolean
  ): Promise<Outcome> {
    const bytes = media.fileSize || 0;
    if (c.kind === 'scheduled' || c.kind === 'other') {
      return { id: media.id, action: 'skipped', bytes: 0, why: c.kind };
    }
    if (!localUploadFile(media.path) && !cloudUploadKey(media.path)) {
      return {
        id: media.id,
        action: 'skipped',
        bytes: 0,
        why: 'not-our-storage',
      };
    }
    if (dryRun) {
      return { id: media.id, action: 'deleted', bytes, why: 'dry-run' };
    }
    const blocking = await this._repository.blockingReference(
      mediaKey(media.path),
      media.id
    );
    if (blocking) {
      return { id: media.id, action: 'skipped', bytes: 0, why: blocking };
    }
    if (c.kind === 'published') {
      const key = mediaKey(media.path);
      const thumbnail =
        media.thumbnail ||
        (await this.thumbnailer(media, await this.storage()));
      await this.rewritePosts(c.postIds, key, thumbnail, 'expired');
      if (!media.thumbnail && thumbnail) {
        await this._repository.markExpired(media.id, now, thumbnail);
      }
    }
    const removed = await this.removeStoredFile(media, await this.storage());
    if (!removed) {
      return {
        id: media.id,
        action: 'skipped',
        bytes: 0,
        why: 'file-removal-failed',
      };
    }
    await this._repository.markFileRemoved(media.id, now, false);
    return { id: media.id, action: 'deleted', bytes };
  }

  // Sizes the upload paths did not record, so the quota is true: a HEAD each,
  // 500 per run
  private async fillSizes(report: RunReport, dryRun: boolean) {
    const storage = await this.storage();
    if (!storage.sizeOf) {
      return;
    }
    for (const media of await this._repository.needSizes(500)) {
      if (!localUploadFile(media.path) && !cloudUploadKey(media.path)) {
        continue;
      }
      const size = await storage.sizeOf(media.path);
      if (size && !dryRun) {
        await this._repository.setSize(media.id, size);
      }
      if (size) {
        report.sizesFilled++;
      }
    }
  }

  // Objects older than 7 days that no media row, post, channel picture,
  // template or comment mentions. OFF unless MEDIA_ORPHAN_OBJECT_SWEEP=on even
  // in `on` mode, because "nothing mentions it" can only be proven for the
  // places this code knows about; the dry-run log is for reading first.
  private async sweepOrphanObjects(
    report: RunReport,
    now: Date,
    dryRun: boolean,
    budget: number
  ) {
    const storage = await this.storage();
    if (!storage.listObjects) {
      return;
    }
    const enabled = process.env.MEDIA_ORPHAN_OBJECT_SWEEP === 'on';
    const maxScan = Number(process.env.MEDIA_ORPHAN_SCAN_MAX) || 2000;
    let cursor = await this.orphanCursor.get();
    let removed = 0;
    while (report.orphanObjects.scanned < maxScan) {
      const page = await storage.listObjects(cursor, 500);
      for (const o of page.objects) {
        report.orphanObjects.scanned++;
        if (now.getTime() - o.modified.getTime() < ORPHAN_OBJECT_MIN_AGE_MS) {
          continue;
        }
        // the url must be one this app would itself have written
        if (!localUploadFile(o.url) && !cloudUploadKey(o.url)) {
          continue;
        }
        if (await this._repository.referencedAnywhere(mediaKey(o.key))) {
          continue;
        }
        report.orphanObjects.candidates++;
        this._logger.log(
          `${
            dryRun || !enabled ? '[report] orphan object' : 'removing orphan object'
          } ${o.key} (${o.size} bytes)`
        );
        if (!dryRun && enabled && removed < budget) {
          await storage.removeFile(o.url);
          removed++;
          report.orphanObjects.removed++;
        }
      }
      cursor = page.next;
      if (!cursor) {
        break;
      }
    }
    await this.orphanCursor.set(cursor);
  }
}
