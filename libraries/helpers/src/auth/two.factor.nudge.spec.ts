import {
  isNudgeDismissible,
  isNudgeHidden,
  nudgeKey,
  NUDGE_MAX_SNOOZES,
  parseNudgeState,
  snoozeNudge,
} from './two.factor.nudge';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 17, 12, 0, 0);
const none = { until: 0, count: 0 };

describe('two-step nudge snooze', () => {
  it('keys by user id', () => {
    expect(nudgeKey('u1')).toBe('vgh_2fa_nudge_u1');
  });

  it('parses bad storage as an empty state', () => {
    expect(parseNudgeState(null)).toEqual(none);
    expect(parseNudgeState('not json')).toEqual(none);
    expect(parseNudgeState('{"until":"x","count":-4}')).toEqual(none);
    expect(parseNudgeState('{"until":5,"count":2}')).toEqual({ until: 5, count: 2 });
  });

  it('snoozes by kind: staff 7 days, grace 1 day, convenience 14 days', () => {
    expect(snoozeNudge(none, 'staff', T0)).toEqual({ until: T0 + 7 * DAY, count: 1 });
    expect(snoozeNudge(none, 'grace', T0)).toEqual({ until: T0 + DAY, count: 1 });
    expect(snoozeNudge(none, 'convenience', T0)).toEqual({ until: T0 + 14 * DAY, count: 1 });
  });

  it('hides while snoozed and shows again afterwards', () => {
    const s = snoozeNudge(none, 'staff', T0);
    expect(isNudgeHidden(s, 'staff', T0 + DAY)).toBe(true);
    expect(isNudgeHidden(s, 'staff', T0 + 7 * DAY + 1)).toBe(false);
  });

  it('a blocked user cannot dismiss, even with a stored snooze', () => {
    expect(isNudgeDismissible('blocked')).toBe(false);
    const s = { until: T0 + 99 * DAY, count: 9 };
    expect(isNudgeHidden(s, 'blocked', T0)).toBe(false);
    expect(snoozeNudge(none, 'blocked', T0)).toEqual(none);
  });

  it('the convenience nudge stops for good after 3 snoozes', () => {
    let s = none;
    let now = T0;
    for (let i = 0; i < NUDGE_MAX_SNOOZES; i++) {
      expect(isNudgeHidden(s, 'convenience', now)).toBe(false);
      s = snoozeNudge(s, 'convenience', now);
      now = s.until + 1;
    }
    expect(isNudgeHidden(s, 'convenience', now)).toBe(true);
    expect(isNudgeHidden(s, 'convenience', now + 365 * DAY)).toBe(true);
  });

  it('staff and grace banners keep coming back however often they are snoozed', () => {
    const s = { until: T0 - 1, count: 10 };
    expect(isNudgeHidden(s, 'staff', T0)).toBe(false);
    expect(isNudgeHidden(s, 'grace', T0)).toBe(false);
  });
});
