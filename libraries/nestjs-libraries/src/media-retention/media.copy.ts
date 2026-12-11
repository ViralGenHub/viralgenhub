import { formatBytes, RETENTION_DAYS } from './media.retention.config';

// Every user-facing sentence of this feature lives here so the wording is
// reviewed in one place. No server imports: the web app uses this file too.

export const QUOTA_FULL_CODE = 'MEDIA_QUOTA_EXCEEDED';
export const MEDIA_IN_USE_CODE = 'MEDIA_IN_USE';
export const MEDIA_EXPIRED_CODE = 'MEDIA_EXPIRED';

export const quotaFullMessage = (used: number, quota: number) =>
  `Your media library is full (${formatBytes(used)} used of ${formatBytes(
    quota
  )}). Delete media from posts that have already published to free space; published media also expires automatically ${RETENTION_DAYS} days after posting.`;

// The upload would not fit although the library is not full yet
export const quotaWouldExceedMessage = (
  used: number,
  quota: number,
  incoming: number
) =>
  `This upload (${formatBytes(incoming)}) does not fit in your media library (${formatBytes(
    used
  )} used of ${formatBytes(
    quota
  )}). Delete media from posts that have already published to free space; published media also expires automatically ${RETENTION_DAYS} days after posting.`;

export const quotaWarnMessage = (used: number, quota: number) =>
  `Your media library is ${Math.floor(
    (used / quota) * 100
  )}% full (${formatBytes(used)} of ${formatBytes(
    quota
  )}). Use Clean up to remove media from posts that have already published.`;

export const mediaInUseMessage = (count: number) =>
  count === 1
    ? 'This file is used by a post that is scheduled, queued or still a draft, so it cannot be deleted. Remove it from that post first, or wait until the post has published.'
    : `These files are used by posts that are scheduled, queued or still drafts, so they cannot be deleted (${count}). Remove them from those posts first, or wait until the posts have published.`;

export const mediaUsedElsewhereMessage =
  'This file is still used by a saved template, signature, auto-post, clip or profile picture, so it cannot be deleted.';

export const expiredMediaNote = `Media expired after ${RETENTION_DAYS} days`;
export const removedMediaNote = 'Media removed from the library';
export const expiredNoteFor = (reason?: string | null) =>
  reason === 'removed' ? removedMediaNote : expiredMediaNote;
export const expiredPostMessage = `A picture or video in this post expired after ${RETENTION_DAYS} days and is no longer stored. Please add it again.`;


// ---- Clean up dialog -------------------------------------------------------

export const CLEANUP_PRESET_LABELS: Record<
  'published_older_7d' | 'all_published' | 'unused',
  { label: string; help: string }
> = {
  published_older_7d: {
    label: 'Published posts, older than 7 days',
    help: 'Pictures and videos whose posts all published at least 7 days ago.',
  },
  all_published: {
    label: 'Everything already published',
    help: 'Every file that only posts which already published (or failed) use.',
  },
  unused: {
    label: 'Unused files',
    help: 'Files no post uses, added more than an hour ago.',
  },
};

export const cleanupPreviewMessage = (count: number, size: string) =>
  count === 0
    ? 'Nothing matches this clean-up right now.'
    : `${count} ${
        count === 1 ? 'file' : 'files'
      } (${size}) will be permanently deleted from storage. Posts that already published keep a small thumbnail and show "${removedMediaNote}". This cannot be undone.`;

export const cleanupBlockedMessage = (scheduled: number, other: number) => {
  const parts: string[] = [];
  if (scheduled) {
    parts.push(
      `${scheduled} selected ${
        scheduled === 1 ? 'file is' : 'files are'
      } used by scheduled, queued or draft posts and will be kept.`
    );
  }
  if (other) {
    parts.push(
      `${other} selected ${
        other === 1 ? 'file is' : 'files are'
      } used by a template, signature, clip or profile picture and will be kept.`
    );
  }
  return parts.join(' ');
};

export const cleanupDoneMessage = (count: number, size: string) =>
  `Deleted ${count} ${count === 1 ? 'file' : 'files'} and freed ${size}.`;
