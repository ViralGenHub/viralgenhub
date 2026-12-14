import dayjs from 'dayjs';

export const compactNumber = (n: number | null | undefined) =>
  n === null || n === undefined
    ? '-'
    : n >= 1000000
      ? `${(n / 1000000).toFixed(1)}M`
      : n >= 1000
        ? `${(n / 1000).toFixed(1)}K`
        : String(n);

// "9 Dec", not "09 Dec"
export const shortDate = (d: string | Date) => dayjs(d).format('D MMM');

// What a table cell shows when there is no number: the stored reason, else why
// nothing is there yet.
export const emptyCellText = (
  reason: string | null | undefined,
  fallback: string
) => (reason && reason.trim() ? reason : fallback);

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

// Post bodies are stored as HTML ("<p>Hello</p>"); the tables show plain text.
export const plainText = (html: string | null | undefined) =>
  (html || '')
    .replace(/<\s*br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6])\s*>/gi, ' ')
    .replace(/<[^>]*>?/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code =
          e[1].toLowerCase() === 'x'
            ? parseInt(e.slice(2), 16)
            : parseInt(e.slice(1), 10);
        try {
          return String.fromCodePoint(code);
        } catch {
          return m;
        }
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();

export type CellState =
  | { kind: 'value'; value: number | null; metric: 'views' | 'likes' | null }
  | { kind: 'missed' }
  | { kind: 'nodata'; reason: string | null }
  | { kind: 'due'; at: string };

interface CellRow {
  ageHours: number;
  status: 'OK' | 'NO_NUMBERS' | 'ERROR' | 'MISSED';
  reason?: string | null;
  views?: number | null;
  likes?: number | null;
  metric?: 'views' | 'likes' | null;
}

// One age cell. A row wins; with no row, a window still ahead is "due <date>",
// one that has passed was never taken (the post pre-dates tracking).
export const cellState = (
  publishDate: string,
  outcomes: CellRow[],
  age: number,
  now: Date = new Date()
): CellState => {
  const row = outcomes.find((o) => o.ageHours === age);
  if (row?.status === 'OK') {
    return {
      kind: 'value',
      metric: row.metric ?? null,
      value: (row.metric === 'likes' ? row.likes : row.views) ?? null,
    };
  }
  if (row?.status === 'MISSED') {
    return { kind: 'missed' };
  }
  if (row) {
    return { kind: 'nodata', reason: row.reason ?? null };
  }
  const at = dayjs(publishDate).add(age, 'hour');
  return at.isAfter(now)
    ? { kind: 'due', at: at.format('D MMM') }
    : { kind: 'missed' };
};

// True when no window ever produced or will produce anything (every cell missed).
export const allMissed = (states: CellState[]) =>
  states.length > 0 && states.every((s) => s.kind === 'missed');

// "ViralGenHub (Facebook)": many channels can share a name.
export const channelLabel = (name: string, platform: string) =>
  platform ? `${name} (${platform})` : name;
