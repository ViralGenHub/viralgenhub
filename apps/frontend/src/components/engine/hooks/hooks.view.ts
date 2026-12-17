import { safeHttpsUrl, outlierX } from '@gitroom/frontend/components/engine/ideas/idea.view';

export type HookItem = {
  id: string;
  externalId: string;
  formula: string;
  category: string;
  whyItWorks: string | null;
  platform: string;
  exampleUrl: string | null;
  exampleThumbnailUrl: string | null;
  exampleChannel: string | null;
  bestOutlier: number | null;
  timesSeen: number;
  saved: boolean;
  lastSeenAt: string | null;
};

export type HooksResponse = {
  hooks: HookItem[];
  nextCursor: string | null;
  categories: { category: string; count: number }[];
  platforms: string[];
};

export type HookSort = 'outlier' | 'seen' | 'recent';

export type FormulaPart = { text: string; blank: boolean };

// "What if [object] suddenly [change]?" -> text and blank parts
export const splitFormula = (formula: string): FormulaPart[] => {
  const parts: FormulaPart[] = [];
  const re = /\[([^\[\]]+)\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(formula))) {
    if (m.index > last) {
      parts.push({ text: formula.slice(last, m.index), blank: false });
    }
    parts.push({ text: m[1], blank: true });
    last = m.index + m[0].length;
  }
  if (last < formula.length) {
    parts.push({ text: formula.slice(last), blank: false });
  }
  return parts;
};

// "film_trailer" -> "Film trailer"
export const categoryLabel = (c: string) => {
  const s = c.replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const outlierText = (v: number | null | undefined) => {
  const x = outlierX(v);
  return x === null ? null : `${x}x`;
};

export const hooksQueryString = (q: {
  category?: string;
  platform?: string;
  q?: string;
  saved?: boolean;
  sort?: HookSort;
  cursor?: string;
}) => {
  const p = new URLSearchParams({ limit: '60' });
  if (q.category) p.set('category', q.category);
  if (q.platform) p.set('platform', q.platform);
  if (q.q?.trim()) p.set('q', q.q.trim());
  if (q.saved) p.set('saved', 'true');
  if (q.sort && q.sort !== 'outlier') p.set('sort', q.sort);
  if (q.cursor) p.set('cursor', q.cursor);
  return p.toString();
};

export { safeHttpsUrl };
