'use client';

import { FC, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  isNudgeDismissible,
  isNudgeHidden,
  NudgeKind,
  nudgeKey,
  NudgeState,
  parseNudgeState,
  snoozeNudge,
} from '@gitroom/helpers/auth/two.factor.nudge';

const SETUP_PATH = '/settings?tab=security';

// Two-step sign-in is a soft nudge, not a requirement (Joseph, 17 Dec 2026).
// Reads the `security` block of /user/self.
//  - staff without 2FA: "add it to use the admin area" (the server still keeps
//    staff out of /admin and impersonation), snoozed 7 days;
//  - workspace requires 2FA, grace running: days-left banner, snoozed 1 day;
//  - workspace requires 2FA, grace over (`blocked`): the owner's own choice, so
//    this is the ONE case that still redirects to the setup page (with a
//    message that says why) and the banner cannot be dismissed;
//  - everyone else without 2FA once the account has mattered for a while
//    (`nudge`): a convenience prompt to add a passkey, snoozed 14 days, and
//    gone for good after 3 snoozes.
// "Not now" is remembered in this browser (vgh_2fa_nudge_<userId>).
// Nobody else is ever redirected.
export const SecurityNotice: FC = () => {
  const user = useUser();
  const t = useT();
  const toaster = useToaster();
  const router = useRouter();
  const path = usePathname();
  const sec = user?.security;
  const userId = user?.id;
  const onSetupPage = !!path?.startsWith('/settings');
  const [stored, setStored] = useState<NudgeState | null>(null);

  const kind: NudgeKind | null = sec?.forceSetup
    ? sec.reason === 'staff'
      ? 'staff'
      : sec.blocked
      ? 'blocked'
      : 'grace'
    : sec?.nudge
    ? 'convenience'
    : null;

  // localStorage is read after mount so the first render matches the server.
  useEffect(() => {
    if (!userId) {
      return;
    }
    setStored(parseNudgeState(window.localStorage.getItem(nudgeKey(userId))));
  }, [userId]);

  useEffect(() => {
    if (!sec?.blocked || user?.impersonate || onSetupPage) {
      return;
    }
    toaster.show(
      t('sec_redirect_blocked', 'Set up two-step sign-in first: your workspace requires it.'),
      'warning'
    );
    router.replace(SETUP_PATH);
  }, [sec?.blocked, onSetupPage, user?.impersonate]);

  const notNow = useCallback(() => {
    if (!userId || !kind) {
      return;
    }
    const next = snoozeNudge(stored || { until: 0, count: 0 }, kind);
    window.localStorage.setItem(nudgeKey(userId), JSON.stringify(next));
    setStored(next);
  }, [userId, kind, stored]);

  if (!kind || user?.impersonate || !stored) {
    return null;
  }
  if (isNudgeHidden(stored, kind)) {
    return null;
  }

  return (
    <div
      role="status"
      className="rounded-[10px] border border-amber-500/40 bg-amber-500/10 px-[16px] py-[10px] text-[14px] flex flex-wrap items-center justify-between gap-[8px]"
    >
      <span>
        {kind === 'staff'
          ? t('sec_nudge_staff', 'Add two-step sign-in to use the admin area.')
          : kind === 'blocked'
          ? t('sec_banner_blocked', 'Your workspace requires two-step sign-in. Set it up to continue.')
          : kind === 'grace'
          ? t('sec_banner_grace', 'Your workspace requires two-step sign-in. {{n}} day(s) left to set it up.', {
              n: sec?.graceDaysLeft,
            })
          : t('sec_nudge_convenience', 'Sign in with one tap and keep your channels safe: add a passkey.')}
      </span>
      <span className="flex items-center gap-[12px]">
        <a href={SETUP_PATH} className="underline font-[600]">
          {t('sec_nudge_set_up', 'Set up')}
        </a>
        {isNudgeDismissible(kind) && (
          <button type="button" onClick={notNow} className="underline">
            {t('sec_nudge_not_now', 'Not now')}
          </button>
        )}
      </span>
    </div>
  );
};
