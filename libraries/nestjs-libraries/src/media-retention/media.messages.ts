import { HttpException } from '@nestjs/common';
import { formatBytes, RETENTION_DAYS } from './media.retention.config';

// Every user-facing sentence of this feature lives here so the wording is
// reviewed in one place.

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
export const expiredPostMessage = `A picture or video in this post expired after ${RETENTION_DAYS} days and is no longer stored. Please add it again.`;

export class MediaQuotaExceededException extends HttpException {
  constructor(used: number, quota: number, incoming = 0) {
    const message =
      incoming && used + incoming > quota && used < quota
        ? quotaWouldExceedMessage(used, quota, incoming)
        : quotaFullMessage(used, quota);
    // `message` for the web app, `msg` for the public API's error shape,
    // `code` for scripts (the Nebulight governor)
    super(
      {
        statusCode: 413,
        code: QUOTA_FULL_CODE,
        message,
        msg: message,
        usedBytes: used,
        quotaBytes: quota,
        incomingBytes: incoming,
      },
      413
    );
  }
}

export class MediaInUseException extends HttpException {
  constructor(count: number, reason: 'scheduled' | 'other' = 'scheduled') {
    const message =
      reason === 'other' ? mediaUsedElsewhereMessage : mediaInUseMessage(count);
    super(
      { statusCode: 409, code: MEDIA_IN_USE_CODE, message, msg: message },
      409
    );
  }
}
