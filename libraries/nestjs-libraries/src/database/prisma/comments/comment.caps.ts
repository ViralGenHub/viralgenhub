// Limits on automatic replies, per channel. In code on purpose: changing one
// is a release, not a setting. "Day" and "hour" are rolling windows. Replies a
// person sent from the inbox count too, so the two together stay quiet. The
// per-post limits cover the post's whole life; the daily channel limit always
// wins.
export const CAPS = {
  perDay: 30,
  perPost: 12,
  // a post that takes off: only the per-post limit rises, to the daily limit
  hitPerPost: 30,
  perHour: 6,
  perPersonDay: 1,
  perPersonFollowUpDay: 3,
};

export interface SentReply {
  createdAt: Date;
  postId: string;
  authorKey: string | null;
}

export type CapReason = 'day' | 'hour' | 'post' | 'person';

export const capReason = (
  sent: SentReply[],
  next: {
    postId: string;
    authorKey: string | null;
    followUp: boolean;
    hitMode: boolean;
    // every reply ever sent under this post
    onPost: number;
  },
  now = new Date()
): CapReason | null => {
  const since = (hours: number) =>
    sent.filter((s) => s.createdAt.getTime() > now.getTime() - hours * 3600000);
  const day = since(24);
  if (day.length >= CAPS.perDay) {
    return 'day';
  }
  if (since(1).length >= CAPS.perHour) {
    return 'hour';
  }
  if (next.onPost >= (next.hitMode ? CAPS.hitPerPost : CAPS.perPost)) {
    return 'post';
  }
  // someone we cannot tell apart is never answered automatically
  if (!next.authorKey) {
    return 'person';
  }
  const limit = next.followUp ? CAPS.perPersonFollowUpDay : CAPS.perPersonDay;
  if (day.filter((s) => s.authorKey === next.authorKey).length >= limit) {
    return 'person';
  }
  return null;
};
