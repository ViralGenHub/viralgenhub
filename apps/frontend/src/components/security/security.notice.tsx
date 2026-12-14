'use client';

import { FC, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

const SETUP_PATH = '/settings?tab=security';

// Security phase B5a, items 4 and 5. Reads the `security` block of /user/self.
//  - the workspace requires 2FA and the grace is running: a banner with the
//    days left, and one redirect to the setup page per browser session;
//  - grace over (blocked) or staff without 2FA: always sent to the setup page.
export const SecurityNotice: FC = () => {
  const user = useUser();
  const t = useT();
  const router = useRouter();
  const path = usePathname();
  const sec = user?.security;
  const onSetupPage = path?.startsWith('/settings');

  useEffect(() => {
    if (!sec?.forceSetup || onSetupPage || user?.impersonate) {
      return;
    }
    const always = sec.blocked || sec.reason === 'staff';
    const seen =
      typeof window !== 'undefined' &&
      window.sessionStorage.getItem('vgh_2fa_redirected');
    if (always || !seen) {
      window.sessionStorage.setItem('vgh_2fa_redirected', '1');
      router.replace(SETUP_PATH);
    }
  }, [sec?.forceSetup, sec?.blocked, sec?.reason, onSetupPage]);

  if (!sec?.forceSetup || user?.impersonate) {
    return null;
  }

  return (
    <div
      role="status"
      className="mb-[8px] rounded-[10px] border border-amber-500/40 bg-amber-500/10 px-[16px] py-[10px] text-[14px] flex flex-wrap items-center justify-between gap-[8px]"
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
