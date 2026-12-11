import { DAY_MS, RETENTION_DAYS } from './media.retention.config';

// Posts reference media by PATH inside JSON text (Post.image, Post.content,
// Sets.content ...), not by a foreign key, so "is this file still used" is
// answered by matching file names. Matching is by the bare file name (a random
// 10-32 character id plus extension), lower-cased, because the host part of a
// path has changed over time (local uploads, then R2, then a custom domain).
// A false match only ever PROTECTS a file; it can never delete one.

const FILE_NAME = /[A-Za-z0-9_-]{6,}\.(?:jpe?g|png|gif|webp|avif|bmp|tiff?|mp4|mov)/gi;

export const mediaKey = (urlOrPath: string | null | undefined): string => {
  if (!urlOrPath) {
    return '';
  }
  const noQuery = String(urlOrPath).split(/[?#]/)[0];
  let last = noQuery.split('/').pop() || '';
  try {
    last = decodeURIComponent(last);
  } catch (e) {
    // keep the raw segment
  }
  return last.trim().toLowerCase();
};

// every file name found in a piece of text (JSON or HTML)
export const fileKeysIn = (text: string | null | undefined): Set<string> => {
  const keys = new Set<string>();
  if (!text) {
    return keys;
  }
  for (const m of String(text).matchAll(FILE_NAME)) {
    keys.add(m[0].toLowerCase());
  }
  return keys;
};

export type PostState = 'QUEUE' | 'PUBLISHED' | 'ERROR' | 'DRAFT';

export interface PostRef {
  id: string;
  state: PostState;
  image: string | null;
  content: string | null;
  updatedAt: Date;
  publishDate: Date;
  intervalInDays: number | null;
}

export interface KeyUsage {
  // posts that will still need the file: queued (also publishing and retrying),
  // draft, or recurring
  scheduledPostIds: Set<string>;
  // posts that are finished with it: published or failed for good
  finishedPostIds: Set<string>;
  // newest activity among the finished posts
  lastUse: Date | null;
  // saved template / signature / auto-post / clip / profile picture
  otherUse: boolean;
}

export class ReferenceIndex {
  private readonly _keys = new Map<string, KeyUsage>();
  private readonly _protectedMediaIds = new Set<string>();

  private usage(key: string) {
    let u = this._keys.get(key);
    if (!u) {
      u = {
        scheduledPostIds: new Set(),
        finishedPostIds: new Set(),
        lastUse: null,
        otherUse: false,
      };
      this._keys.set(key, u);
    }
    return u;
  }

  addPost(post: PostRef) {
    const keys = new Set<string>([
      ...fileKeysIn(post.image),
      ...fileKeysIn(post.content),
    ]);
    // a recurring post is published again and again: it is never "finished"
    const needsFile =
      post.state === 'QUEUE' ||
      post.state === 'DRAFT' ||
      post.intervalInDays != null;
    // the later of the two dates: updatedAt moves when the publish lands,
    // publishDate when it was planned; either way expiry only gets later
    const when = new Date(
      Math.max(post.updatedAt.getTime(), post.publishDate.getTime())
    );
    for (const key of keys) {
      const u = this.usage(key);
      if (needsFile) {
        u.scheduledPostIds.add(post.id);
      } else {
        u.finishedPostIds.add(post.id);
        if (!u.lastUse || when > u.lastUse) {
          u.lastUse = when;
        }
      }
    }
  }

  // Sets, signatures, auto-posts: free text that may hold a file name
  addOtherText(text: string | null | undefined) {
    for (const key of fileKeysIn(text)) {
      this.usage(key).otherUse = true;
    }
  }

  // Media rows that something points at by id (profile picture, agency logo,
  // OAuth app picture, clip)
  protectMediaId(id: string | null | undefined) {
    if (id) {
      this._protectedMediaIds.add(id);
    }
  }

  forKey(key: string): KeyUsage | undefined {
    return this._keys.get(key);
  }

  isMediaIdProtected(id: string) {
    return this._protectedMediaIds.has(id);
  }
}

export type MediaClass =
  // a post that has not published yet needs it: never touch
  | 'scheduled'
  // used by a template, signature, clip or picture: never touch
  | 'other'
  // only finished posts use it; lastUse says since when
  | 'published'
  // nothing uses it
  | 'unused';

export interface ClassifiedMedia {
  id: string;
  path: string;
  fileSize: number;
  createdAt: Date;
  kind: MediaClass;
  lastUse: Date | null;
  postIds: string[];
}

export const classifyMedia = (
  media: { id: string; path: string; fileSize: number; createdAt: Date },
  index: ReferenceIndex
): ClassifiedMedia => {
  const base = {
    id: media.id,
    path: media.path,
    fileSize: media.fileSize,
    createdAt: media.createdAt,
  };
  const usage = index.forKey(mediaKey(media.path));
  if (usage && usage.scheduledPostIds.size) {
    return {
      ...base,
      kind: 'scheduled',
      lastUse: null,
      postIds: [...usage.scheduledPostIds],
    };
  }
  if ((usage && usage.otherUse) || index.isMediaIdProtected(media.id)) {
    return { ...base, kind: 'other', lastUse: null, postIds: [] };
  }
  if (usage && usage.finishedPostIds.size) {
    return {
      ...base,
      kind: 'published',
      lastUse: usage.lastUse,
      postIds: [...usage.finishedPostIds],
    };
  }
  return { ...base, kind: 'unused', lastUse: null, postIds: [] };
};

export const expiryDate = (lastUse: Date) =>
  new Date(lastUse.getTime() + RETENTION_DAYS * DAY_MS);

export const isExpired = (c: ClassifiedMedia, now: Date) =>
  c.kind === 'published' &&
  !!c.lastUse &&
  expiryDate(c.lastUse).getTime() <= now.getTime();

export const isPublishedOlderThan = (
  c: ClassifiedMedia,
  now: Date,
  days: number
) =>
  c.kind === 'published' &&
  !!c.lastUse &&
  c.lastUse.getTime() + days * DAY_MS <= now.getTime();

// Rewrites the media items of one post's `image` JSON: the item whose file is
// `key` points at its thumbnail (when there is one) and carries `expired`, so
// every screen can say so instead of showing a broken picture. Items it does
// not match are returned untouched; unparseable JSON is returned as it came.
export const markPostImageExpired = (
  imageJson: string | null,
  key: string,
  thumbnail: string | null,
  reason: 'expired' | 'removed'
): { json: string | null; changed: boolean } => {
  if (!imageJson) {
    return { json: imageJson, changed: false };
  }
  let items: any;
  try {
    items = JSON.parse(imageJson);
  } catch (e) {
    return { json: imageJson, changed: false };
  }
  if (!Array.isArray(items)) {
    return { json: imageJson, changed: false };
  }
  let changed = false;
  const next = items.map((item) => {
    if (!item || typeof item !== 'object' || mediaKey(item.path) !== key) {
      return item;
    }
    changed = true;
    return {
      ...item,
      ...(thumbnail ? { path: thumbnail, thumbnail } : {}),
      expired: reason,
      expiredPath: item.expiredPath || item.path,
    };
  });
  return { json: changed ? JSON.stringify(next) : imageJson, changed };
};

// Does a post's image JSON hold an expired item? (create/update guard)
export const hasExpiredMedia = (images: unknown): boolean =>
  Array.isArray(images) &&
  images.some((i) => i && typeof i === 'object' && !!(i as any).expired);
