// Pure display rules for an idea card (no React), kept apart so they can be
// tested. Honest-claims rules: odds always carry n, thin history shows no
// percentage, a missing number shows a reason and never 0.

export type IdeaTarget = {
  platform: string;
  transferProb: number | null;
  n: number;
  note: string;
};

export type IdeaStatus = 'NEW' | 'APPROVED' | 'MADE' | 'POSTED' | 'DROPPED';

export type IdeaItem = {
  id: string;
  externalId: string;
  status: IdeaStatus;
  topic: string;
  claim: string | null;
  sourcePlatform: string;
  sourceUrl: string | null;
  sourceChannel: string | null;
  sourceOutlier: number | null;
  score: number | null;
  why: string[];
  factors: Record<
    string,
    { value: number; weight: number; reason: string }
  > | null;
  expiresAt: string | null;
  targetPlatforms: IdeaTarget[];
  formatClass: string;
  blueprintRef: string | null;
  provenance: {
    engine?: string;
    generated_at?: string;
    inputs?: string[];
  } | null;
  feedback: string | null;
  draftGroup: string | null;
  // contract v1.1, all optional (older rows have none)
  sound?: IdeaSound | null;
  sourceThumbnailUrl?: string | null;
  sourceEmbedUrl?: string | null;
  sourceHook?: string | null;
};

export type IdeaSound = {
  summary?: string;
  voice?: {
    present: boolean;
    style?: string | null;
    wpm?: number | null;
    hook_line?: string | null;
  } | null;
  music?: {
    present: boolean;
    mood?: string | null;
    tempo?: 'slow' | 'mid' | 'fast' | null;
    genre?: string | null;
    build_at_s?: number | null;
  } | null;
  sfx?: string | null;
  balance?: 'voice-led' | 'music-led' | 'even' | 'silent' | null;
  platform_sound?: { name: string; url?: string | null } | null;
};

// The player is only ever framed from these hosts (the backend checks the same
// list on ingest; this is the second lock before an iframe is rendered).
const EMBED_HOSTS = [
  'youtube.com',
  'www.youtube-nocookie.com',
  'tiktok.com',
  'instagram.com',
  'threads.net',
  'bsky.app',
];

export const safeEmbedUrl = (u: string | null | undefined): string | null => {
  if (!u) {
    return null;
  }
  try {
    const url = new URL(u);
    const h = url.hostname.toLowerCase();
    return url.protocol === 'https:' &&
      EMBED_HOSTS.some((d) => h === d || h.endsWith(`.${d}`))
      ? url.toString()
      : null;
  } catch (err) {
    return null;
  }
};

export const safeHttpsUrl = (u: string | null | undefined): string | null => {
  if (!u) {
    return null;
  }
  try {
    return new URL(u).protocol === 'https:' ? u : null;
  } catch (err) {
    return null;
  }
};

const BALANCE_TEXT: Record<string, [string, string]> = {
  'voice-led': ['ideas_sound_balance_voice', 'The voice leads, music sits underneath'],
  'music-led': ['ideas_sound_balance_music', 'The music leads, little or no talking'],
  even: ['ideas_sound_balance_even', 'Voice and music share the space evenly'],
  silent: ['ideas_sound_balance_silent', 'No sound to speak of'],
};
export const balanceText = (b: string | null | undefined) =>
  (b && BALANCE_TEXT[b]) || null;

export const soundSummary = (s: IdeaSound | null | undefined) =>
  (s?.summary || '').trim();

// below this many past cases we show no percentage
export const MIN_ODDS_N = 5;

const PLATFORM_NAMES: Record<string, string> = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
  x: 'X',
  bluesky: 'Bluesky',
  linkedin: 'LinkedIn',
  'linkedin-page': 'LinkedIn Page',
  pinterest: 'Pinterest',
  mastodon: 'Mastodon',
  'instagram-standalone': 'Instagram',
  'tiktok-business': 'TikTok Business',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  reddit: 'Reddit',
  tumblr: 'Tumblr',
  lemmy: 'Lemmy',
  gmb: 'Google Business',
  wordpress: 'WordPress',
  devto: 'Dev.to',
};

export const platformName = (p: string) =>
  PLATFORM_NAMES[(p || '').toLowerCase()] ||
  (p ? p.charAt(0).toUpperCase() + p.slice(1) : '');

export const oddsView = (t: IdeaTarget) => {
  const thin = t.transferProb === null || t.transferProb === undefined || t.n < MIN_ODDS_N;
  return {
    thin,
    to: platformName(t.platform),
    n: t.n,
    pct: thin ? null : Math.round((t.transferProb as number) * 100),
  };
};

// Odds lines only name targets other than the source ("YouTube hits also did 2x
// on YouTube" is meaningless); none left means no odds block at all.
export const oddsTargets = (
  idea: Pick<IdeaItem, 'sourcePlatform' | 'targetPlatforms'>
) =>
  (idea.targetPlatforms || []).filter(
    (tp) =>
      (tp.platform || '').toLowerCase() !==
      (idea.sourcePlatform || '').toLowerCase()
  );

// The engine sends 0..1; the card shows 0..100.
export const scoreText = (score: number) =>
  String(Math.round(score <= 1 ? score * 100 : score));

// Only cross-platform odds with enough past cases are worth showing.
export const oddsQualified = (
  idea: Pick<IdeaItem, 'sourcePlatform' | 'targetPlatforms'>
) =>
  oddsTargets(idea).filter(
    (tp) =>
      tp.transferProb !== null &&
      tp.transferProb !== undefined &&
      tp.n >= MIN_ODDS_N
  );

// Defensive: older exports sent "key: text" reasons.
const WHY_PREFIX = /^[a-z_]+:\s+/;

// The multiplier comes from one field only (sourceOutlier). Free-text reasons
// that quote their own multiplier are dropped so two numbers can never show.
const MULTIPLIER = /\b\d+(\.\d+)?\s*[x\u00d7]/i;
export const whyLines = (
  idea: Pick<IdeaItem, 'why' | 'sourceOutlier'>
): string[] =>
  (idea.why || [])
    .map((w) => w.replace(WHY_PREFIX, ''))
    .filter(
      (w) =>
        idea.sourceOutlier === null ||
        idea.sourceOutlier === undefined ||
        !MULTIPLIER.test(w)
    );

// Readable names for the engine's score factors.
export const FACTOR_LABELS: Record<string, [string, string]> = {
  outlier: ['ideas_factor_outlier', 'Outlier strength'],
  velocity: ['ideas_factor_velocity', 'Speed'],
  repeat: ['ideas_factor_repeat', 'Repeats on other channels'],
  fast: ['ideas_factor_fast', 'Quick to make'],
  on_niche: ['ideas_factor_on_niche', 'Fits your niche'],
  covered: ['ideas_factor_covered', 'Not covered yet'],
  urgency: ['ideas_factor_urgency', 'Time left'],
};

export const outlierX = (v: number | null | undefined) =>
  v === null || v === undefined || !isFinite(v) ? null : Math.round(v * 10) / 10;

export type ExpiryView =
  | { kind: 'evergreen' }
  | { kind: 'expired'; at: Date }
  | { kind: 'soon' | 'later'; hours: number; days: number };

export const expiryView = (
  expiresAt: string | null | undefined,
  now: Date = new Date()
): ExpiryView => {
  if (!expiresAt) {
    return { kind: 'evergreen' };
  }
  const at = new Date(expiresAt);
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) {
    return { kind: 'expired', at };
  }
  const hours = Math.ceil(ms / 3600000);
  return {
    kind: hours < 24 ? 'soon' : 'later',
    hours,
    days: Math.ceil(hours / 24),
  };
};

export const remainingText = (e: { hours: number; days: number }) =>
  e.hours < 24 ? `${e.hours} h` : `${e.days} d`;

export const isExpired = (i: Pick<IdeaItem, 'expiresAt'>, now = new Date()) =>
  expiryView(i.expiresAt, now).kind === 'expired';

export const IDEA_COLUMNS: IdeaStatus[] = [
  'NEW',
  'APPROVED',
  'MADE',
  'POSTED',
  'DROPPED',
];

export const groupByStatus = (
  items: IdeaItem[],
  hideExpired: boolean,
  now = new Date()
) => {
  const out: Record<IdeaStatus, IdeaItem[]> = {
    NEW: [],
    APPROVED: [],
    MADE: [],
    POSTED: [],
    DROPPED: [],
  };
  for (const i of items) {
    // only a New idea can be hidden for being expired: the rest are history
    if (hideExpired && i.status === 'NEW' && isExpired(i, now)) {
      continue;
    }
    out[i.status]?.push(i);
  }
  return out;
};
