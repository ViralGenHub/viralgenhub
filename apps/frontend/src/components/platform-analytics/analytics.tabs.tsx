'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { PlatformAnalytics } from '@gitroom/frontend/components/platform-analytics/platform.analytics';
import { ResultsPage } from '@gitroom/frontend/components/engine/results/results.page';

// Analytics is one page with two tabs: "Channels" (platform analytics) and
// "Posts" (post results, only when the results screen is on for the workspace).
// /results redirects to /analytics?tab=posts.
export const AnalyticsTabs: FC = () => {
  const t = useT();
  const user = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const hasPosts = !!user?.engineUi?.results;
  const tab = hasPosts && search.get('tab') === 'posts' ? 'posts' : 'channels';

  const go = (next: 'channels' | 'posts') =>
    router.replace(next === 'posts' ? `${pathname}?tab=posts` : pathname);

  const tabs = [
    { id: 'channels' as const, label: t('analytics_tab_channels', 'Channels') },
    ...(hasPosts
      ? [{ id: 'posts' as const, label: t('analytics_tab_posts', 'Posts') }]
      : []),
  ];

  return (
    <div className="flex flex-col flex-1 min-w-0 gap-[1px]">
      {tabs.length > 1 && (
        <div
          role="tablist"
          className="flex gap-[8px] bg-newBgColorInner px-[20px] pt-[12px] mobile:px-[12px]"
        >
          {tabs.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={tab === x.id}
              onClick={() => go(x.id)}
              className={clsx(
                'px-[14px] py-[8px] text-[14px] font-[600] border-b-2 cursor-pointer',
                tab === x.id
                  ? 'border-[#612BD3]'
                  : 'border-transparent text-customColor18 hover:text-newTextColor'
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-1 min-w-0 gap-[1px] mobile:flex-col">
        {tab === 'posts' ? <ResultsPage /> : <PlatformAnalytics />}
      </div>
    </div>
  );
};
