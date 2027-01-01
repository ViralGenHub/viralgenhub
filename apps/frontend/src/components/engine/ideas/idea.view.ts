import { platformName } from '../../launches/platform.name';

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
  // set by the server on an approved idea whose draft has no picture or video
  draftNeedsMedia?: boolean;
  // contract v1.1, all optional (older rows have none)
  sound?: IdeaSound | null;
  analysis?: IdeaAnalysis | null;
  sourceThumbnailUrl?: string | null;
  sourceEmbedUrl?: string | null;
  sourceHook?: string | null;
  // only on ideas listed across workspaces
  workspaceId?: string;
  workspaceName?: string;
  // another of the user's workspaces worked on much the same topic lately
  warning?: SisterWarning | null;
};

export type SisterWarning = { workspaceName: string; topic: string };
export type IdeaWorkspace = { id: string; name: string; newIdeas: number };

// which workspaces the board shows: this one, all, or one picked by id
export const SCOPE_THIS = 'this';
export const SCOPE_ALL = 'all';

export const isElsewhere = (
  idea: Pick<IdeaItem, 'workspaceId'>,
  currentOrgId: string | undefined
) => !!idea.workspaceId && idea.workspaceId !== currentOrgId;

// an idea of another workspace is acted on in that workspace, by its own route
export const ideaPath = (
  idea: Pick<IdeaItem, 'id' | 'workspaceId'>,
  currentOrgId: string | undefined
) =>
  isElsewhere(idea, currentOrgId)
    ? `/idea-workspaces/${idea.workspaceId}/ideas/${idea.id}`
    : `/ideas/${idea.id}`;

// copied from another of the user's workspaces: no source video, no score
export const isCopy = (idea: Pick<IdeaItem, 'sourcePlatform'>) =>
  idea.sourcePlatform === 'workspace';

export type IdeaSection = {
  name: string;
  start_s: number;
  end_s: number;
  purpose?: string | null;
};

// The engine's own-words reading of why the source worked (all optional).
export type IdeaAnalysis = {
  hook_formula?: string | null;
  belief?: string | null;
  reality?: string | null;
  why_it_works?: string | null;
  visual_hook?: string | null;
  sections?: IdeaSection[] | null;
};

export type AnalysisTab = 'idea' | 'hook' | 'structure' | 'look';

const has = (s: string | null | undefined) => !!(s && s.trim());

// Tabs that have something to show, in a fixed order.
export const analysisTabs = (a: IdeaAnalysis | null | undefined): AnalysisTab[] => {
  const out: AnalysisTab[] = [];
  if (!a) {
    return out;
  }
  if (has(a.belief) || has(a.reality) || has(a.why_it_works)) {
    out.push('idea');
  }
  if (has(a.hook_formula)) {
    out.push('hook');
  }
  if (a.sections?.length) {
    out.push('structure');
  }
  if (has(a.visual_hook)) {
    out.push('look');
  }
  return out;
};

export const sectionTime = (s: IdeaSection) =>
  `${Math.round(s.start_s)}\u2013${Math.round(s.end_s)}s`;

// One idea as clean markdown, for pasting into any assistant. Our own words
// and public facts only: the source's title/wording is left out on purpose.
export const ideaMarkdown = (i: IdeaItem): string => {
  const L: string[] = [`# ${i.topic}`];
  if (has(i.claim)) {
    L.push('', `**Our angle:** ${i.claim}`);
  }
  const src = isCopy(i)
    ? ''
    : [platformName(i.sourcePlatform), i.sourceChannel].filter(Boolean).join(' \u00b7 ');
  const x = i.sourceOutlier == null ? '' : `, ${(Math.round(i.sourceOutlier * 10) / 10).toString()}x the channel median`;
  if (src || i.sourceUrl) {
    L.push('', `**Source:** ${src}${x}${i.sourceUrl ? ` (${i.sourceUrl})` : ''}`);
  }
  if (i.why?.length) {
    L.push('', '## Why now', ...i.why.map((w) => `- ${w}`));
  }
  const a = i.analysis;
  if (a) {
    if (has(a.belief) || has(a.reality)) {
      L.push('', '## Belief vs reality');
      if (has(a.belief)) L.push(`- Belief: ${a.belief}`);
      if (has(a.reality)) L.push(`- Reality: ${a.reality}`);
    }
    if (has(a.why_it_works)) L.push('', '## Why it works', a.why_it_works as string);
    if (has(a.hook_formula)) L.push('', '## Hook formula', a.hook_formula as string);
    if (a.sections?.length) {
      L.push('', '## Structure', ...a.sections.map((s) => `- ${s.name} (${sectionTime(s)})${has(s.purpose) ? `: ${s.purpose}` : ''}`));
    }
    if (has(a.visual_hook)) L.push('', '## Opening visual', a.visual_hook as string);
  }
  const snd = soundSummary(i.sound);
  if (snd) {
    L.push('', '## Sound', snd);
  }
  return L.join('\n') + '\n';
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

// kept here so existing imports keep working
export { platformName };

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

// ---------------------------------------------------------------------------
// Views of the Ideas page. One entry per view: adding another (for example
// 'hooks') is one line here plus its component in ideas.board.tsx.
// ---------------------------------------------------------------------------
export const IDEAS_VIEW_KEY = 'vgh_ideas_view';

export const IDEAS_VIEWS = [
  ['board', 'ideas_view_board', 'Board'],
  ['triage', 'ideas_view_triage', 'Triage'],
  ['hooks', 'ideas_view_hooks', 'Hooks'],
] as const;

export type IdeasView = (typeof IDEAS_VIEWS)[number][0];

export const parseIdeasView = (raw: string | null | undefined): IdeasView =>
  IDEAS_VIEWS.find(([v]) => v === raw)?.[0] ?? 'board';

// ---------------------------------------------------------------------------
// Triage: only New ideas, best score first (no score last, then stable order).
// ---------------------------------------------------------------------------
export const triageList = (
  items: IdeaItem[],
  hideExpired: boolean,
  now = new Date()
): IdeaItem[] =>
  items
    .map((idea, index) => ({ idea, index }))
    .filter(
      ({ idea }) =>
        idea.status === 'NEW' && !(hideExpired && isExpired(idea, now))
    )
    .sort((a, b) => {
      const sa = a.idea.score ?? -Infinity;
      const sb = b.idea.score ?? -Infinity;
      return sa === sb ? a.index - b.index : sb - sa;
    })
    .map(({ idea }) => idea);

// When the selected idea leaves the list (approved, dropped) the selection
// moves to whatever now sits at its old position, or the last row.
export const nextSelectedId = (
  ids: string[],
  selectedId: string | null,
  lastIndex: number
): string | null => {
  if (!ids.length) {
    return null;
  }
  if (selectedId && ids.includes(selectedId)) {
    return selectedId;
  }
  return ids[Math.min(Math.max(lastIndex, 0), ids.length - 1)];
};

// "3 h", "2 d": how long ago the engine produced the idea. Null when unknown.
export const ageText = (
  generatedAt: string | null | undefined,
  now = new Date()
): string | null => {
  if (!generatedAt) {
    return null;
  }
  const ms = now.getTime() - new Date(generatedAt).getTime();
  if (!isFinite(ms)) {
    return null;
  }
  const hours = Math.max(0, Math.floor(ms / 3600000));
  return hours < 24 ? `${Math.max(1, hours)} h` : `${Math.floor(hours / 24)} d`;
};

// Keys the triage view must leave alone: typing in a field, an open dialog,
// or a modifier held (browser and OS shortcuts).
export const triageKeyIgnored = (e: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  targetTag?: string | null;
  targetEditable?: boolean;
  dialogOpen: boolean;
}) =>
  e.ctrlKey ||
  e.metaKey ||
  e.altKey ||
  e.dialogOpen ||
  !!e.targetEditable ||
  ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.targetTag || '').toUpperCase());

export const DROP_REASONS = [
  ['off_niche', 'ideas_drop_reason_off_niche', 'Off niche'],
  ['covered', 'ideas_drop_reason_covered', 'Already covered'],
  ['slow', 'ideas_drop_reason_slow', 'Too slow to make'],
  ['other', 'ideas_drop_reason_other', 'Other'],
] as const;

// "YouTube and Instagram", "YouTube, TikTok and Instagram": each name once.
export const platformList = (ids: string[], and = 'and') => {
  const names = Array.from(new Set(ids.map(platformName).filter(Boolean)));
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`;
};

// once a draft exists, opening it is the next step: nothing left to approve
export const hasDraft = (idea: Pick<IdeaItem, 'status' | 'draftGroup'>) =>
  idea.status === 'APPROVED' && !!idea.draftGroup;

export const canApprove = (idea: Pick<IdeaItem, 'status' | 'draftGroup'>) =>
  (idea.status === 'NEW' || idea.status === 'APPROVED') && !hasDraft(idea);

export const isWordsOnly = (
  idea: Pick<IdeaItem, 'status' | 'draftGroup' | 'draftNeedsMedia'>
) => hasDraft(idea) && !!idea.draftNeedsMedia;
