import {
  buildUsage,
  formatBytes,
  GIB,
  quotaBytesFor,
  quotaLevel,
  retentionMode,
  runCap,
} from './media.retention.config';
import {
  MediaInUseException,
  MediaQuotaExceededException,
  quotaWarnMessage,
} from './media.messages';

describe('quota config', () => {
  it('defaults to 10 GiB for every organization and honours MEDIA_QUOTA_BYTES', () => {
    expect(quotaBytesFor({ id: 'a', plan: 'free' }, {})).toBe(10 * GIB);
    expect(quotaBytesFor({ id: 'a', plan: 'pro' }, {})).toBe(10 * GIB);
    expect(quotaBytesFor(null, { MEDIA_QUOTA_BYTES: '1073741824' })).toBe(GIB);
    // garbage falls back to the default, never to 0 (which would refuse everything)
    expect(quotaBytesFor(null, { MEDIA_QUOTA_BYTES: 'abc' })).toBe(10 * GIB);
    expect(quotaBytesFor(null, { MEDIA_QUOTA_BYTES: '-5' })).toBe(10 * GIB);
  });

  it('warns at 80% and 95%, full at 100%', () => {
    const q = 100;
    expect(quotaLevel(79, q)).toBe('ok');
    expect(quotaLevel(80, q)).toBe('warn');
    expect(quotaLevel(94, q)).toBe('warn');
    expect(quotaLevel(95, q)).toBe('critical');
    expect(quotaLevel(99, q)).toBe('critical');
    expect(quotaLevel(100, q)).toBe('full');
    expect(quotaLevel(130, q)).toBe('full');
    expect(buildUsage(8 * GIB, 10 * GIB)).toMatchObject({
      percent: 80,
      level: 'warn',
      retentionDays: 30,
    });
  });

  it('mode defaults to dry-run; only "on" deletes', () => {
    expect(retentionMode({})).toBe('dry-run');
    expect(retentionMode({ MEDIA_RETENTION_MODE: 'on' })).toBe('on');
    expect(retentionMode({ MEDIA_RETENTION_MODE: 'OFF' })).toBe('off');
    expect(retentionMode({ MEDIA_RETENTION_MODE: 'yes please' })).toBe('dry-run');
    expect(runCap({})).toBe(200);
    expect(runCap({ MEDIA_RETENTION_RUN_CAP: '5' })).toBe(5);
  });

  it('formats sizes for messages', () => {
    expect(formatBytes(10 * GIB)).toBe('10 GB');
    expect(formatBytes(9.6 * GIB)).toBe('9.6 GB');
    expect(formatBytes(512 * 1024 * 1024)).toBe('512 MB');
  });
});

describe('user-facing messages', () => {
  it('library full: exact text, 413, machine code, both message and msg', () => {
    const err = new MediaQuotaExceededException(10 * GIB, 10 * GIB);
    expect(err.getStatus()).toBe(413);
    const body: any = err.getResponse();
    expect(body.code).toBe('MEDIA_QUOTA_EXCEEDED');
    expect(body.message).toBe(
      'Your media library is full (10 GB used of 10 GB). Delete media from posts that have already published to free space; published media also expires automatically 30 days after posting. Deleted media is permanently removed and cannot be recovered.'
    );
    expect(body.msg).toBe(body.message);
    expect(body.usedBytes).toBe(10 * GIB);
  });

  it('upload that does not fit names the size', () => {
    const body: any = new MediaQuotaExceededException(
      9 * GIB,
      10 * GIB,
      2 * GIB
    ).getResponse();
    expect(body.message).toContain('This upload (2 GB) does not fit');
    expect(body.code).toBe('MEDIA_QUOTA_EXCEEDED');
  });

  it('in use: 409 with code and plain wording', () => {
    const err = new MediaInUseException(1);
    expect(err.getStatus()).toBe(409);
    expect((err.getResponse() as any).code).toBe('MEDIA_IN_USE');
    expect((err.getResponse() as any).message).toContain(
      'scheduled, queued or still a draft'
    );
  });

  it('warning text', () => {
    expect(quotaWarnMessage(8.5 * GIB, 10 * GIB)).toBe(
      'Your media library is 85% full (8.5 GB of 10 GB). Use Clean up to remove media from posts that have already published. Deleted media is permanently removed and cannot be recovered.'
    );
  });
});

import {
  CLEANUP_CONFIRM_WARNING,
  RETENTION_NOTICE_LINES,
  retentionLibraryNote,
} from './media.copy';

describe('permanent-deletion warnings', () => {
  it('every warning says permanent, 30 days, not a backup service', () => {
    const all = [...RETENTION_NOTICE_LINES, retentionLibraryNote].join(' ');
    expect(all).toMatch(/30 days/);
    expect(all).toMatch(/permanently removed and cannot be recovered|permanent and cannot be recovered/);
    expect(all).toMatch(/not a backup service/);
    expect(all).toMatch(/your own (copy|originals)/);
    expect(CLEANUP_CONFIRM_WARNING).toMatch(/cannot be recovered/);
  });
  it('usage reports the retention mode', () => {
    expect(buildUsage(0, GIB, 'on').retentionMode).toBe('on');
    expect(buildUsage(0, GIB).retentionMode).toBe('dry-run');
  });
});
