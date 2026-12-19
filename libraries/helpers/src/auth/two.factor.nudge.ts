// Browser-side rules for the two-step sign-in banner: how long "Not now" hides
// it. Pure (no storage, no clock of its own, no node imports) so the app can
// use it and a unit test can cover it. The component keeps the result in
// localStorage under `vgh_2fa_nudge_<userId>`.

const DAY_MS = 24 * 60 * 60 * 1000;

export type NudgeKind = 'staff' | 'grace' | 'convenience' | 'blocked';

// Days "Not now" hides the banner; null = cannot be dismissed.
export const NUDGE_SNOOZE_DAYS: Record<NudgeKind, number | null> = {
  staff: 7,
  grace: 1,
  convenience: 14,
  blocked: null,
};

// After this many snoozes the convenience nudge stops for good.
export const NUDGE_MAX_SNOOZES = 3;

export type NudgeState = { until: number; count: number };

export const nudgeKey = (userId: string) => `vgh_2fa_nudge_${userId}`;

export const parseNudgeState = (raw: string | null | undefined): NudgeState => {
  try {
    const v = JSON.parse(raw || '');
    const until = Number(v?.until);
    const count = Number(v?.count);
    return {
      until: isFinite(until) ? until : 0,
      count: isFinite(count) && count > 0 ? Math.floor(count) : 0,
    };
  } catch (err) {
    return { until: 0, count: 0 };
  }
};

export const isNudgeDismissible = (kind: NudgeKind) =>
  NUDGE_SNOOZE_DAYS[kind] !== null;

export const isNudgeHidden = (
  state: NudgeState,
  kind: NudgeKind,
  now = Date.now()
): boolean => {
  if (!isNudgeDismissible(kind)) {
    return false;
  }
  if (kind === 'convenience' && state.count >= NUDGE_MAX_SNOOZES) {
    return true;
  }
  return state.until > now;
};

export const snoozeNudge = (
  state: NudgeState,
  kind: NudgeKind,
  now = Date.now()
): NudgeState => {
  const days = NUDGE_SNOOZE_DAYS[kind];
  return days === null
    ? state
    : { until: now + days * DAY_MS, count: state.count + 1 };
};
