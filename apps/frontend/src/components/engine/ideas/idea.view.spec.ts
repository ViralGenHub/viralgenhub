import {
  canApprove,
  hasDraft,
  isWordsOnly,
  expiryView,
  groupByStatus,
  IdeaItem,
  oddsQualified,
  oddsTargets,
  oddsView,
  outlierX,
  scoreText,
  whyLines,
  remainingText,
  safeEmbedUrl,
  safeHttpsUrl,
  balanceText,
  parseIdeasView,
  triageList,
  nextSelectedId,
  ageText,
  triageKeyIgnored,
  platformList,
  ideaMarkdown,
  ideaPath,
  isCopy,
  isElsewhere,
} from './idea.view';

const NOW = new Date('2026-12-12T12:00:00Z');
const idea = (over: Partial<IdeaItem>): IdeaItem =>
  ({ id: 'i', status: 'NEW', expiresAt: null, ...over } as IdeaItem);

describe('idea card view rules', () => {
  it('odds carry n and show a percentage only from n=5', () => {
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

describe('idea card consistency rules', () => {
  const tp = (platform: string) => ({ platform, transferProb: 0.6, n: 20, note: '' });
  it('odds never name the source platform as a target', () => {
    const i = idea({ sourcePlatform: 'YouTube', targetPlatforms: [tp('youtube'), tp('tiktok')] });
    expect(oddsTargets(i).map((t) => t.platform)).toEqual(['tiktok']);
    expect(oddsTargets(idea({ sourcePlatform: 'youtube', targetPlatforms: [tp('youtube')] }))).toEqual([]);
  });
  it('score is a whole number on 0..100 (engine sends 0..1)', () => {
    expect(scoreText(95)).toBe('95');
    expect(scoreText(94.6)).toBe('95');
    expect(scoreText(0.7427)).toBe('74');
    expect(scoreText(1)).toBe('100');
  });
  it('why strips a leading "key: " prefix', () => {
    expect(whyLines({ why: ['on_niche: topic label', 'Still gaining ~7,700 views an hour'], sourceOutlier: null })).toEqual(['topic label', 'Still gaining ~7,700 views an hour']);
  });
  it('odds need n>=5 and a probability, and never name the source', () => {
    const t = (platform: string, transferProb: number | null, n: number) => ({ platform, transferProb, n, note: '' });
    const i = idea({ sourcePlatform: 'youtube', targetPlatforms: [t('youtube', 0.5, 50), t('tiktok', 0.68, 41), t('instagram', 0.9, 4), t('bluesky', null, 9)] });
    expect(oddsQualified(i).map((x) => x.platform)).toEqual(['tiktok']);
    expect(oddsQualified(idea({ sourcePlatform: 'youtube', targetPlatforms: [t('instagram', 0.9, 4)] }))).toEqual([]);
  });
  it('a reason that quotes its own multiplier is dropped when the field has one', () => {
    const why = ['Beat its channel median 3x', 'Fits your niche'];
    expect(whyLines({ why, sourceOutlier: 2 })).toEqual(['Fits your niche']);
    expect(whyLines({ why, sourceOutlier: null })).toEqual(why);
  });
});

describe('idea v1.1 display helpers', () => {
  it('only frames https embeds from the allow-listed hosts', () => {
    expect(safeEmbedUrl('https://www.youtube.com/embed/abc')).toContain('youtube.com/embed');
    expect(safeEmbedUrl('https://www.tiktok.com/embed/v2/1')).not.toBeNull();
    expect(safeEmbedUrl('https://evil.example.com/embed/1')).toBeNull();
    expect(safeEmbedUrl('https://youtube.com.evil.com/x')).toBeNull();
    expect(safeEmbedUrl('http://www.youtube.com/embed/abc')).toBeNull();
    expect(safeEmbedUrl('javascript:alert(1)')).toBeNull();
    expect(safeEmbedUrl(null)).toBeNull();
  });
  it('safeHttpsUrl rejects non-https', () => {
    expect(safeHttpsUrl('https://i.ytimg.com/a.jpg')).not.toBeNull();
    expect(safeHttpsUrl('http://i.ytimg.com/a.jpg')).toBeNull();
  });
  it('balanceText maps known balances and ignores unknown', () => {
    expect(balanceText('voice-led')?.[1]).toMatch(/voice leads/);
    expect(balanceText('loud')).toBeNull();
  });
});

describe('triage helpers', () => {
  it('parseIdeasView falls back to board', () => {
    expect(parseIdeasView('triage')).toBe('triage');
    expect(parseIdeasView('board')).toBe('board');
    expect(parseIdeasView('nope')).toBe('board');
    expect(parseIdeasView(null)).toBe('board');
  });

  it('triageList keeps New only, best score first, no score last', () => {
    const list = triageList(
      [
        idea({ id: 'a', score: 0.5 }),
        idea({ id: 'b', score: 0.9 }),
        idea({ id: 'c', score: null }),
        idea({ id: 'd', score: 0.7, status: 'DROPPED' }),
        idea({ id: 'e', score: 0.5 }),
      ],
      false,
      NOW
    );
    expect(list.map((i) => i.id)).toEqual(['b', 'a', 'e', 'c']);
  });

  it('triageList honours hide expired', () => {
    const items = [
      idea({ id: 'old', score: 1, expiresAt: '2026-12-01T00:00:00Z' }),
      idea({ id: 'ok', score: 0.1 }),
    ];
    expect(triageList(items, true, NOW).map((i) => i.id)).toEqual(['ok']);
    expect(triageList(items, false, NOW)).toHaveLength(2);
  });

  it('nextSelectedId keeps, advances and ends cleanly', () => {
    expect(nextSelectedId(['a', 'b'], 'b', 0)).toBe('b');
    expect(nextSelectedId(['a', 'c'], 'b', 1)).toBe('c');
    expect(nextSelectedId(['a', 'c'], 'b', 5)).toBe('c');
    expect(nextSelectedId(['a'], null, 0)).toBe('a');
    expect(nextSelectedId([], 'b', 0)).toBeNull();
  });

  it('ageText', () => {
    expect(ageText(null, NOW)).toBeNull();
    expect(ageText('nonsense', NOW)).toBeNull();
    expect(ageText('2026-12-12T11:50:00Z', NOW)).toBe('1 h');
    expect(ageText('2026-12-12T07:00:00Z', NOW)).toBe('5 h');
    expect(ageText('2026-12-09T12:00:00Z', NOW)).toBe('3 d');
  });

  it('triageKeyIgnored', () => {
    const base = { ctrlKey: false, metaKey: false, altKey: false, dialogOpen: false };
    expect(triageKeyIgnored(base)).toBe(false);
    expect(triageKeyIgnored({ ...base, metaKey: true })).toBe(true);
    expect(triageKeyIgnored({ ...base, dialogOpen: true })).toBe(true);
    expect(triageKeyIgnored({ ...base, targetTag: 'input' })).toBe(true);
    expect(triageKeyIgnored({ ...base, targetTag: 'SELECT' })).toBe(true);
    expect(triageKeyIgnored({ ...base, targetEditable: true })).toBe(true);
    expect(triageKeyIgnored({ ...base, targetTag: 'BUTTON' })).toBe(false);
  });
});

describe('analysis helpers', () => {
  const a = {
    belief: 'Eclipses are rare',
    reality: 'A simple alignment',
    why_it_works: 'Playful, then clear',
    hook_formula: 'What if [thing] [changed]?',
    visual_hook: 'Crash zoom',
    sections: [{ name: 'hook', start_s: 0, end_s: 4.2, purpose: 'Open' }],
  };
  it('lists only tabs that have content, in a fixed order', () => {
    const { analysisTabs } = require('./idea.view');
    expect(analysisTabs(null)).toEqual([]);
    expect(analysisTabs({ visual_hook: 'x' })).toEqual(['look']);
    expect(analysisTabs(a)).toEqual(['idea', 'hook', 'structure', 'look']);
    expect(analysisTabs({ belief: '  ' })).toEqual([]);
  });
  it('writes clean markdown without the source wording', () => {
    const { ideaMarkdown } = require('./idea.view');
    const md = ideaMarkdown(
      idea({ topic: 'Solar eclipse', claim: 'Our take', sourcePlatform: 'youtube', sourceChannel: 'Chan', sourceOutlier: 12.34,
             sourceUrl: 'https://youtu.be/abc', sourceHook: 'THEIR TITLE', why: ['Still gaining'], analysis: a, sound: { summary: 'Calm voice' } })
    );
    expect(md).toContain('# Solar eclipse');
    expect(md).toContain('12.3x the channel median');
    expect(md).toContain('- hook (0–4s): Open');
    expect(md).toContain('## Hook formula');
    expect(md).not.toContain('THEIR TITLE');
  });
});

describe('platform list for the draft notice', () => {
  it('names each platform once, joined in words', () => {
    expect(platformList(['youtube'])).toBe('YouTube');
    expect(platformList(['youtube', 'instagram', 'instagram-standalone'])).toBe(
      'YouTube and Instagram'
    );
    expect(platformList(['youtube', 'tiktok', 'x'])).toBe('YouTube, TikTok and X');
    expect(platformList([])).toBe('');
  });
});

describe('ideas of another workspace', () => {
  it('are acted on by the route of their own workspace', () => {
    expect(ideaPath({ id: 'i1' }, 'a')).toBe('/ideas/i1');
    expect(ideaPath({ id: 'i1', workspaceId: 'a' }, 'a')).toBe('/ideas/i1');
    expect(ideaPath({ id: 'i1', workspaceId: 'b' }, 'a')).toBe(
      '/idea-workspaces/b/ideas/i1'
    );
    expect(isElsewhere({ workspaceId: 'b' }, 'a')).toBe(true);
    expect(isElsewhere({}, 'a')).toBe(false);
  });

  it('a copy claims no source', () => {
    const copy = idea({
      topic: 'T',
      sourcePlatform: 'workspace',
      sourceChannel: null,
      sourceUrl: null,
      why: [],
    });
    expect(isCopy(copy)).toBe(true);
    expect(ideaMarkdown(copy)).toBe('# T\n');
  });
});

describe('draft buttons and label', () => {
  const idea = (status: string, draftGroup: string | null, needs?: boolean) =>
    ({ status, draftGroup, draftNeedsMedia: needs } as any);

  it('offers approval only while there is no draft', () => {
    expect(canApprove(idea('NEW', null))).toBe(true);
    expect(canApprove(idea('APPROVED', null))).toBe(true);
    expect(canApprove(idea('APPROVED', 'g'))).toBe(false);
    expect(canApprove(idea('MADE', 'g'))).toBe(false);
    expect(hasDraft(idea('APPROVED', 'g'))).toBe(true);
  });

  it('says words only when the draft has no media', () => {
    expect(isWordsOnly(idea('APPROVED', 'g', true))).toBe(true);
    expect(isWordsOnly(idea('APPROVED', 'g', false))).toBe(false);
    expect(isWordsOnly(idea('NEW', null, true))).toBe(false);
  });
});
