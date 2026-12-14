import { allMissed, cellState, channelLabel, compactNumber, emptyCellText, plainText, shortDate } from './results.format';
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

describe('results cells', () => {
  const now = new Date('2026-12-13T10:00:00');
  it('strips tags and decodes entities', () => {
    expect(plainText('<p>Test &amp; post&nbsp;&#39;1&#39;</p><p>two</p>')).toBe("Test & post '1' two");
  });
  it('channel label has the platform', () => {
    expect(channelLabel('ViralGenHub', 'Facebook')).toBe('ViralGenHub (Facebook)');
  });
  it('each age is its own cell', () => {
    const pub = '2026-12-09T10:00:00';
    const out: any[] = [
      { ageHours: 1, status: 'MISSED' },
      { ageHours: 24, status: 'NO_NUMBERS', reason: 'x' },
      { ageHours: 72, status: 'OK', metric: 'views', views: 12, likes: 1 },
    ];
    expect(cellState(pub, out, 1, now).kind).toBe('missed');
    expect(cellState(pub, out, 24, now).kind).toBe('nodata');
    expect(cellState(pub, out, 72, now)).toMatchObject({ kind: 'value', value: 12 });
    expect(cellState(pub, out, 168, now)).toEqual({ kind: 'due', at: '16 Dec' });
  });
  it('all windows missed or passed with no rows collapses to one line', () => {
    const old = '2026-11-01T10:00:00';
    const states = [1, 24, 72, 168].map((a) => cellState(old, [], a, now));
    expect(allMissed(states)).toBe(true);
    const recent = [1, 24, 72, 168].map((a) => cellState('2026-12-09T10:00:00', [], a, now));
    expect(allMissed(recent)).toBe(false);
  });
  it('Bluesky rows are measured on engagements (likes + replies + reposts)', () => {
    const out: any[] = [
      { ageHours: 24, status: 'OK', metric: 'engagements', views: null, likes: 10, comments: 3, shares: 2 },
    ];
    expect(cellState('2026-12-09T10:00:00', out, 24, now)).toEqual({
      kind: 'value',
      metric: 'engagements',
      value: 15,
    });
  });
});
