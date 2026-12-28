// Is the calendar what this account's viewers respond to? Each post's result at
// 48 hours is compared with its own channel's middle result. Medians, never
// averages (one hit is a lead, not a pattern), and an idea (a post tag) is only
// judged from 5 posts up. It suggests a mix; it never moves a post.
export const MIN_POSTS = 5;
export const MIX = { proven: 0.6, variations: 0.25 };

export interface FitPost {
  postId: string;
  integrationId: string;
  metric: string;
  value: number;
  tags: string[];
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const round = (n: number) => Math.round(n * 100) / 100;

export const audienceFit = (posts: FitPost[], allTags: string[], slots: number) => {
  // views on one channel are never compared with likes on another
  const channels = new Map<string, number[]>();
  const key = (p: FitPost) => `${p.integrationId}:${p.metric}`;
  posts.forEach((p) => channels.set(key(p), [...(channels.get(key(p)) || []), p.value]));
  const measured = posts.flatMap((p) => {
    const values = channels.get(key(p))!;
    const middle = median(values);
    return values.length >= MIN_POSTS && middle > 0
      ? [{ ...p, ratio: p.value / middle }]
      : [];
  });
  const names = [...new Set([...allTags, ...measured.flatMap((p) => p.tags)])];
  const ideas = names
    .map((tag) => {
      const ratios = measured.filter((p) => p.tags.includes(tag)).map((p) => p.ratio);
      const judged = ratios.length >= MIN_POSTS;
      return {
        tag,
        posts: ratios.length,
        median: judged ? round(median(ratios)) : null,
        best: ratios.length ? round(Math.max(...ratios)) : null,
        verdict: !judged
          ? ('too_few' as const)
          : median(ratios) >= 1
            ? ('proven' as const)
            : ('below' as const),
      };
    })
    .sort((a, b) => (b.median ?? -1) - (a.median ?? -1) || b.posts - a.posts);
  const proven = ideas.filter((i) => i.verdict === 'proven').map((i) => i.tag);
  const fresh = ideas.filter((i) => i.verdict === 'too_few').map((i) => i.tag);
  const provenSlots = Math.round(slots * MIX.proven);
  const variationSlots = Math.min(slots - provenSlots, Math.round(slots * MIX.variations));
  return {
    measuredPosts: measured.length,
    untagged: measured.filter((p) => !p.tags.length).length,
    ideas,
    mix:
      proven.length && slots > 0
        ? {
            slots,
            proven: provenSlots,
            variations: variationSlots,
            fresh: slots - provenSlots - variationSlots,
            provenIdeas: proven,
            newIdeas: fresh,
          }
        : null,
  };
};
