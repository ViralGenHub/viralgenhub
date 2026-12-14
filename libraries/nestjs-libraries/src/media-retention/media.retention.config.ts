// Media retention and quota policy (Joseph, 11 Dec 2026).
//
// - Published media expires RETENTION_DAYS after the LAST published use of the
//   file; a small thumbnail stays so the calendar and history still render.
// - Every workspace library has a byte quota (one figure for every plan for
//   now; quotaBytesFor() is the single place to make it per plan later).
// - The daily worker runs in MEDIA_RETENTION_MODE: off | dry-run (default:
//   logs what it would do, deletes nothing) | on.

export const GIB = 1024 * 1024 * 1024;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const RETENTION_DAYS = 30;
// a file nothing uses, found by the "Unused files" clean-up, must be at least
// this old so a picture being composed right now is never taken from under it
export const UNUSED_MIN_AGE_MS = 60 * 60 * 1000;
export const ORPHAN_OBJECT_MIN_AGE_MS = 7 * DAY_MS;
export const PRESET_PUBLISHED_OLDER_DAYS = 7;

export const QUOTA_WARN_PERCENT = 80;
export const QUOTA_CRITICAL_PERCENT = 95;

type Env = Record<string, string | undefined>;

export type RetentionMode = 'off' | 'dry-run' | 'on';

const positiveInt = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

export const retentionMode = (env: Env = process.env): RetentionMode => {
  const v = (env.MEDIA_RETENTION_MODE || 'dry-run').trim().toLowerCase();
  return v === 'on' || v === 'off' ? v : 'dry-run';
};

// Hard cap of files removed per run (per kind), so a bug or a bad date can
// never empty a bucket in one night
export const runCap = (env: Env = process.env) =>
  positiveInt(env.MEDIA_RETENTION_RUN_CAP, 200);

// Per-organization quota. Today one figure for everybody; when plans get their
// own storage, look the plan up here and nowhere else. MEDIA_QUOTA_BYTES
// overrides the default of 10 GiB.
export const quotaBytesFor = (
  _organization?: { id?: string; plan?: string } | null,
  env: Env = process.env
) => positiveInt(env.MEDIA_QUOTA_BYTES, 10 * GIB);

export type QuotaLevel = 'ok' | 'warn' | 'critical' | 'full';

export interface MediaUsage {
  usedBytes: number;
  quotaBytes: number;
  percent: number;
  level: QuotaLevel;
  retentionDays: number;
  // 'on' once the daily expiry really deletes; the web app shows its one-time
  // notice only then
  retentionMode: RetentionMode;
}

export const quotaLevel = (used: number, quota: number): QuotaLevel => {
  if (used >= quota) return 'full';
  const percent = (used / quota) * 100;
  if (percent >= QUOTA_CRITICAL_PERCENT) return 'critical';
  if (percent >= QUOTA_WARN_PERCENT) return 'warn';
  return 'ok';
};

export const buildUsage = (
  used: number,
  quota: number,
  mode: RetentionMode = retentionMode()
): MediaUsage => ({
  usedBytes: used,
  quotaBytes: quota,
  percent: Math.min(100, Math.floor((used / quota) * 100)),
  level: quotaLevel(used, quota),
  retentionDays: RETENTION_DAYS,
  retentionMode: mode,
});

// 10 GB, 9.6 GB, 512 MB, 30 KB: for the messages only
export const formatBytes = (bytes: number) => {
  if (bytes >= GIB) {
    const gb = bytes / GIB;
    return `${gb >= 10 ? Math.round(gb) : Math.round(gb * 10) / 10} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }
  return `${Math.max(0, Math.round(bytes / 1024))} KB`;
};
