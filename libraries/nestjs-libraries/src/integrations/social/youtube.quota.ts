// YouTube Data API quota meter (grant of 7 Dec 2026, project 869490223790):
// 16,000 units/day default bucket and a separate videos.insert bucket of 800/day.
// YouTube resets at midnight Pacific time, so the day key is the Pacific date.
// Everything is env-tunable because the cost of one upload (1 unit per the grant
// note, ~1,600 in older docs) must be confirmed in the Cloud Console first.

export interface QuotaRedis {
  incrby(key: string, by: number): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  set?(key: string, value: string, ...args: any[]): Promise<unknown>;
}

const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

export const youtubeQuotaConfig = () => ({
  dailyUnits: num('YT_DAILY_DEFAULT_UNITS', 16000),
  dailyUploads: num('YT_DAILY_UPLOADS', 800),
  uploadUnits: num('YT_UPLOAD_UNITS', 1),
  thumbnailUnits: num('YT_THUMBNAIL_UNITS', 50),
  // an organisation may take at most this share of the upload bucket, and never more than the hard cap
  orgShare: num('YT_ORG_SHARE', 0.1),
  orgMaxUploads: num('YT_ORG_MAX_UPLOADS', 50),
  orgMinUploads: num('YT_ORG_MIN_UPLOADS', 5),
  alertAt: num('YT_ALERT_AT', 0.8),
});

// 'YYYY-MM-DD' in America/Los_Angeles (handles DST)
export const pacificDay = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

const keys = (day: string, orgId?: string) => ({
  units: `yt:units:${day}`,
  uploads: `yt:uploads:${day}`,
  org: orgId ? `yt:org:${orgId}:${day}` : '',
  alert: `yt:alert80:${day}`,
});

export type QuotaDecision =
  | { ok: true }
  | { ok: false; reason: 'org' | 'uploads' | 'units'; message: string };

export const YT_RESET_NOTE = 'YouTube resets its daily limits at midnight Pacific time';

// Checks BEFORE starting an upload. A Redis outage never blocks posting.
export const checkYoutubeUpload = async (
  redis: QuotaRedis,
  orgId: string,
  exempt = false,
  now: Date = new Date()
): Promise<QuotaDecision> => {
  const c = youtubeQuotaConfig();
  const k = keys(pacificDay(now), orgId);
  try {
    const [units, uploads, org] = await Promise.all([
      redis.get(k.units),
      redis.get(k.uploads),
      redis.get(k.org),
    ]);
    if (Number(uploads || 0) + 1 > c.dailyUploads) {
      return { ok: false, reason: 'uploads', message: `YouTube's daily upload limit for ViralGenHub is used up. ${YT_RESET_NOTE}; please schedule this video for tomorrow.` };
    }
    if (Number(units || 0) + c.uploadUnits > c.dailyUnits) {
      return { ok: false, reason: 'units', message: `YouTube's daily limit for ViralGenHub is used up. ${YT_RESET_NOTE}; please schedule this video for tomorrow.` };
    }
    const orgCap = Math.min(c.orgMaxUploads, Math.max(c.orgMinUploads, Math.floor(c.dailyUploads * c.orgShare)));
    if (!exempt && Number(org || 0) + 1 > orgCap) {
      return { ok: false, reason: 'org', message: `Your workspace has used its fair share of YouTube uploads today (${orgCap}). ${YT_RESET_NOTE}; please schedule the rest for tomorrow.` };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
};

// Records usage AFTER a successful call. Returns true the first time a bucket crosses the alert line today.
export const recordYoutubeUsage = async (
  redis: QuotaRedis,
  orgId: string,
  usage: { uploads?: number; units?: number },
  now: Date = new Date()
): Promise<{ alert: boolean; units: number; uploads: number }> => {
  const c = youtubeQuotaConfig();
  const k = keys(pacificDay(now), orgId);
  try {
    let units = 0;
    let uploads = 0;
    if (usage.units) {
      units = Number(await redis.incrby(k.units, usage.units));
      await redis.expire(k.units, 172800);
    }
    if (usage.uploads) {
      uploads = Number(await redis.incrby(k.uploads, usage.uploads));
      await redis.expire(k.uploads, 172800);
      await redis.incrby(k.org, usage.uploads);
      await redis.expire(k.org, 172800);
    }
    const over = units >= c.dailyUnits * c.alertAt || uploads >= c.dailyUploads * c.alertAt;
    let alert = false;
    if (over) {
      // once per day: the first incrby that returns 1 wins
      alert = Number(await redis.incrby(k.alert, 1)) === 1;
      if (alert) await redis.expire(k.alert, 172800);
    }
    return { alert, units, uploads };
  } catch {
    return { alert: false, units: 0, uploads: 0 };
  }
};

export const youtubeQuotaUsage = async (redis: QuotaRedis, now: Date = new Date()) => {
  const c = youtubeQuotaConfig();
  const k = keys(pacificDay(now));
  const [u, up] = await Promise.all([redis.get(k.units), redis.get(k.uploads)]);
  return {
    day: pacificDay(now),
    units: Number(u || 0),
    unitsLimit: c.dailyUnits,
    uploads: Number(up || 0),
    uploadsLimit: c.dailyUploads,
  };
};
