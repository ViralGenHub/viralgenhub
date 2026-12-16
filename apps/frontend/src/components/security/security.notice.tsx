'use client';

import { FC, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';

const SETUP_PATH = '/settings?tab=security';
const SEEN_KEY = 'vgh_2fa_redirected';

// Security phase B5a, items 4 and 5. Reads the `security` block of /user/self.
//  - staff without 2FA, or a workspace that requires 2FA while the grace runs:
//    a banner, and ONE redirect to the setup page per browser session, only
//    when the session starts away from Settings. Having Settings open counts
//    as seen, so clicking Calendar (or any menu item) from Settings always
//    works (16 Dec 2026: staff were bounced back to Settings on every click,
//    which looked like the Calendar refusing to load). Staff are still kept
//    out of /admin and impersonation by the server (adminBlocked).
//  - grace over (blocked): always sent back to the setup page, with a message
//    that says why, never a silent bounce.
export const SecurityNotice: FC = () => {
  const user = useUser();
  const t = useT();
  const toaster = useToaster();
  const router = useRouter();
  const path = usePathname();
  const sec = user?.security;
  const onSetupPage = path?.startsWith('/settings');

  useEffect(() => {
    if (!sec?.forceSetup || user?.impersonate || typeof window === 'undefined') {
      return;
    }
    if (onSetupPage) {
      window.sessionStorage.setItem(SEEN_KEY, '1');
      return;
    }
    if (sec.blocked) {
      toaster.show(
        t('sec_redirect_blocked', 'Set up two-step sign-in first: your workspace requires it.'),
        'warning'
      );
      router.replace(SETUP_PATH);
      return;
    }
    if (!window.sessionStorage.getItem(SEEN_KEY)) {
      window.sessionStorage.setItem(SEEN_KEY, '1');
      router.replace(SETUP_PATH);
    }
  }, [sec?.forceSetup, sec?.blocked, onSetupPage, user?.impersonate]);

  if (!sec?.forceSetup || user?.impersonate) {
    return null;
  }

  return (
    <div
      role="status"
      className="rounded-[10px] border border-amber-500/40 bg-amber-500/10 px-[16px] py-[10px] text-[14px] flex flex-wrap items-center justify-between gap-[8px]"
    >
      <span>
        {sec.reason === 'staff'
          ? t('sec_banner_staff', 'Two-step sign-in is required for staff accounts.')
          : sec.blocked
          ? t('sec_banner_blocked', 'Your workspace requires two-step sign-in. Set it up to continue.')
          : t('sec_banner_grace', 'Your workspace requires two-step sign-in. {{n}} day(s) left to set it up.', {
              n: sec.graceDaysLeft,
            })}
      </span>
      <a href={SETUP_PATH} className="underline font-[600]">
        {t('sec_set_up_now', 'Set up now')}
      </a>
    </div>
  );
};
