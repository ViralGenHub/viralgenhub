import { AnalyticsData } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

export const OUTCOME_AGES = [1, 24, 72, 168] as const;
// the extra snapshot audience fit compares posts at, only for plans that have it
export const FIT_AGE = 48;

export type OutcomeNumbers = {
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  reach: number | null;
};

type NumberKey = keyof OutcomeNumbers;

// Provider labels (as the per-post analytics return them) mapped to our number
// columns. Keyed by providerIdentifier, "default" is the fallback. Labels that
// are not listed stay in `metrics` only.
const LABELS: Record<string, Partial<Record<NumberKey, string[]>>> = {
  default: {
    views: ['Views', 'Impressions'],
    likes: ['Likes', 'Reactions'],
    comments: ['Comments', 'Replies'],
    shares: ['Shares', 'Retweets', 'Reposts'],
    saves: ['Saves', 'Bookmarks'],
    reach: ['Reach', 'Unique Impressions'],
  },
  // Facebook reels report "Plays" (their view count) and "Engagement"
  // (comments + shares on videos).
  facebook: {
    views: ['Views', 'Impressions', 'Plays'],
  },
  // Bluesky has no view count at all
  bluesky: {
    views: [],
    comments: ['Replies'],
    shares: ['Reposts'],
  },
};

// Platforms with no view count: the ratio uses total engagements (likes +
// replies + reposts) and the UI labels the number "Engagements".
export const ENGAGEMENT_ONLY = ['bluesky'];

export type OutcomeMetric = 'views' | 'likes' | 'engagements';

export const engagementsOf = (n: {
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
}) =>
  (n.likes ?? 0) + (n.comments ?? 0) + (n.shares ?? 0);

// Post settings are stored as a JSON string; stories carry post_type 'story'.
export const isStorySettings = (settings: string | null | undefined) => {
  if (!settings) {
    return false;
  }
  try {
    return JSON.parse(settings)?.post_type === 'story';
  } catch {
    return false;
  }
};

// Providers that cannot give per-post numbers, with the reason shown in the UI.
const NO_NUMBERS: Record<string, string> = {
  instagram: 'Instagram view counts are not available for this post type',
  'instagram-standalone':
    'Instagram view counts are not available for this post type',
  dribbble: 'Dribbble does not give per-post numbers',
  gmb: 'Google Business Profile does not give per-post numbers',
};

export const noNumbersReason = (
  providerIdentifier: string,
  supported: boolean
) =>
  NO_NUMBERS[providerIdentifier] ||
  (supported
    ? 'The platform returned no numbers for this post'
    : 'This platform does not give per-post numbers');

const latest = (row: AnalyticsData): number | null => {
  const last = row.data?.[row.data.length - 1];
  const n = Number(last?.total);
  return Number.isFinite(n) ? Math.round(n) : null;
};

export const normaliseMetrics = (
  providerIdentifier: string,
  data: AnalyticsData[]
) => {
  const table = { ...LABELS.default, ...(LABELS[providerIdentifier] || {}) };
  const metrics: Record<string, number> = {};
  const out: OutcomeNumbers = {
    views: null,
    likes: null,
    comments: null,
    shares: null,
    saves: null,
    reach: null,
  };
  for (const row of data || []) {
    const value = latest(row);
    if (value === null) {
      continue;
    }
    metrics[row.label] = value;
    for (const key of Object.keys(table) as NumberKey[]) {
      if (out[key] === null && table[key]!.includes(row.label)) {
        out[key] = value;
      }
    }
  }
  // the number the ratio uses: views when the platform gives them, else likes
  const hasEngagement =
    out.likes !== null || out.comments !== null || out.shares !== null;
  const metric: OutcomeMetric | null =
    out.views !== null
      ? 'views'
      : ENGAGEMENT_ONLY.includes(providerIdentifier) && hasEngagement
        ? 'engagements'
        : out.likes !== null
          ? 'likes'
          : null;
  return { numbers: out, metrics, metric };
};
