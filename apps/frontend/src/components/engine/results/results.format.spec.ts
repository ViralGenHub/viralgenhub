import { compactNumber, emptyCellText, shortDate } from './results.format';
import { formatNextPost } from '../../overview/overview.format';

describe('results formatting', () => {
  it('dates have no leading zero', () => {
    expect(shortDate('2026-12-09T10:00:00')).toBe('9 Dec');
  });
  it('compact numbers', () => {
    expect(compactNumber(4500)).toBe('4.5K');
    expect(compactNumber(null)).toBe('-');
  });
  it('empty cell shows the stored reason, else the fallback', () => {
    expect(emptyCellText('Platform gives no per-post numbers', 'Not measured yet')).toBe(
      'Platform gives no per-post numbers'
    );
    expect(emptyCellText(null, 'Not measured yet')).toBe('Not measured yet');
  });
});

describe('overview next post', () => {
  const t = (_k: string, f: string) => f;
  const now = new Date('2026-12-12T10:00:00');
  it('today, tomorrow and later, 24 h, no seconds', () => {
    expect(formatNextPost('2026-12-12T23:35:45', t, now)).toBe('Today, 23:35');
    expect(formatNextPost('2026-12-13T09:00:00', t, now)).toBe('Tomorrow, 09:00');
    expect(formatNextPost('2026-12-14T09:00:00', t, now)).toBe('14 Dec, 09:00');
  });
});
