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
