import {
  expiryView,
  groupByStatus,
  IdeaItem,
  oddsView,
  outlierX,
  remainingText,
} from './idea.view';

const NOW = new Date('2026-12-12T12:00:00Z');
const idea = (over: Partial<IdeaItem>): IdeaItem =>
  ({ id: 'i', status: 'NEW', expiresAt: null, ...over } as IdeaItem);

describe('idea card view rules', () => {
  it('odds carry n and show a percentage only from n=10', () => {
    expect(oddsView({ platform: 'tiktok', transferProb: 0.68, n: 41, note: '' })).toMatchObject({
      thin: false,
      pct: 68,
      n: 41,
      to: 'TikTok',
    });
    expect(oddsView({ platform: 'instagram', transferProb: 0.9, n: 4, note: '' })).toMatchObject({
      thin: true,
      pct: null,
      n: 4,
    });
    expect(oddsView({ platform: 'x', transferProb: null, n: 50, note: '' }).thin).toBe(true);
  });

  it('expiry: evergreen, red under 24 h, later, expired', () => {
    expect(expiryView(null, NOW).kind).toBe('evergreen');
    const soon = expiryView('2026-12-13T02:00:00Z', NOW);
    expect(soon.kind).toBe('soon');
    expect(remainingText(soon as any)).toBe('14 h');
    const later = expiryView('2026-12-15T12:00:00Z', NOW);
    expect(later.kind).toBe('later');
    expect(remainingText(later as any)).toBe('3 d');
    expect(expiryView('2026-12-12T11:00:00Z', NOW).kind).toBe('expired');
  });

  it('a missing outlier number is null, never 0', () => {
    expect(outlierX(null)).toBeNull();
    expect(outlierX(5.234)).toBe(5.2);
  });

  it('board columns group by status and hide expired New ideas only', () => {
    const items = [
      idea({ id: 'a', status: 'NEW', expiresAt: '2026-12-01T00:00:00Z' }),
      idea({ id: 'b', status: 'NEW' }),
      idea({ id: 'c', status: 'POSTED', expiresAt: '2026-12-01T00:00:00Z' }),
    ];
    const all = groupByStatus(items, false, NOW);
    expect(all.NEW).toHaveLength(2);
    const hidden = groupByStatus(items, true, NOW);
    expect(hidden.NEW.map((i) => i.id)).toEqual(['b']);
    expect(hidden.POSTED).toHaveLength(1);
    expect(hidden.DROPPED).toEqual([]);
  });
});
