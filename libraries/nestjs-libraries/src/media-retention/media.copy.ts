import { formatBytes, RETENTION_DAYS } from './media.retention.config';

// Every user-facing sentence of this feature lives here so the wording is
// reviewed in one place. No server imports: the web app uses this file too.

export const QUOTA_FULL_CODE = 'MEDIA_QUOTA_EXCEEDED';
export const MEDIA_IN_USE_CODE = 'MEDIA_IN_USE';
export const MEDIA_EXPIRED_CODE = 'MEDIA_EXPIRED';

// ---- Permanent deletion warnings (Joseph, 11 Dec 2026) ----------------------
// Deleted and expired files are removed from storage and cannot be recovered:
// the media storage is not backed up. These sentences are shown in the library,
// the banners, the Clean up confirm step and the one-time notice. Wording is
// reviewed in one place; the site Terms and Privacy pages say the same.

export const PERMANENT_SHORT =
  'Deleted media is permanently removed and cannot be recovered.';

export const RETENTION_NOTICE_TITLE = 'Media is removed 30 days after it is last used';
export const RETENTION_NOTICE_LINES = [
  `Pictures and videos in posts that have published are removed from our storage ${RETENTION_DAYS} days after their last use. A small thumbnail stays so your calendar and history still show the post.`,
  'Deleted and expired media is permanently removed and cannot be recovered. ViralGenHub is a scheduling tool, not a backup service: keep your own copy of every original file.',
  'Media in posts that are scheduled, queued or drafts is never removed this way.',
];

// Short line under the library's usage bar (shown wherever media is uploaded
// or picked for a post)
export const retentionLibraryNote = `Published media is removed ${RETENTION_DAYS} days after its last use. Deletions are permanent and cannot be recovered. ViralGenHub is not a backup service: keep your own originals.`;

// Clean up confirm step: shown before every delete; the first one also needs a tick
export const CLEANUP_CONFIRM_WARNING =
  'Deleted files are permanently removed from storage and cannot be recovered. ViralGenHub does not keep a backup of your media, so make sure you still have your own copy of anything you may need again.';
export const CLEANUP_ACK_LABEL =
  'I understand these files cannot be recovered and that I keep my own originals.';

export const quotaFullMessage = (used: number, quota: number) =>
  `Your media library is full (${formatBytes(used)} used of ${formatBytes(
    quota
  )}). Delete media from posts that have already published to free space; published media also expires automatically ${RETENTION_DAYS} days after posting. ${PERMANENT_SHORT}`;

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
  )}). Delete media from posts that have already published to free space; published media also expires automatically ${RETENTION_DAYS} days after posting. ${PERMANENT_SHORT}`;

export const quotaWarnMessage = (used: number, quota: number) =>
  `Your media library is ${Math.floor(
    (used / quota) * 100
  )}% full (${formatBytes(used)} of ${formatBytes(
    quota
  )}). Use Clean up to remove media from posts that have already published. ${PERMANENT_SHORT}`;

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
