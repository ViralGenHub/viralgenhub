import { HttpException } from '@nestjs/common';
import {
  MEDIA_IN_USE_CODE,
  mediaInUseMessage,
  mediaUsedElsewhereMessage,
  QUOTA_FULL_CODE,
  quotaFullMessage,
  quotaWouldExceedMessage,
} from './media.copy';

export * from './media.copy';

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
