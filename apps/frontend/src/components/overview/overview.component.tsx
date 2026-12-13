'use client';

import { formatNextPost } from '@gitroom/frontend/components/overview/overview.format';
import { planDisplayName } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import React, { FC, useCallback } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';

interface OverviewRow {
  id: string;
  name: string;
  plan: string;
  channels: number;
  disconnectedChannels: number;
  nextScheduledAt: string | null;
  publishedLast7Days: number;
  failedLast24Hours: number;
  drafts: number;
  newIdeas: number;
  ownWinsLast7Days: number;
}

interface OverviewResponse {
  workspaces: OverviewRow[];
}

const useOverview = () => {
  const fetch = useFetch();
  const user = useUser();
  const load = useCallback(async () => {
    // Only call /user/overview when the server says it is enabled for this user.
    const gate = await fetch('/user/overview/enabled');
    if (!gate.ok || !(await gate.json())?.enabled) {
      throw new Error('overview_off');
    }
    const res = await fetch('/user/overview');
    if (!res.ok) {
      throw new Error(String(res.status));
    }
    return (await res.json()) as OverviewResponse;
  }, []);
  return useSWR<OverviewResponse>(user?.engineUi?.overview ? 'overview' : null, load, {
    revalidateOnFocus: false,
  });
};

const Problem: FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="text-red-500 font-[600]">{children}</span>
);

export const OverviewComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const user = useUser();
  const { data, error, isLoading, mutate } = useOverview();

  const open = useCallback(
    (id: string) => async () => {
      if (id !== user?.orgId) {
        await fetch('/user/change-org', {
          method: 'POST',
          body: JSON.stringify({ id }),
        });
      }
      window.location.href = '/launches';
    },
    [user?.orgId]
  );

  if (isLoading) {
    return <LoadingComponent />;
  }

  if (error) {
    return (
      <div className="flex flex-col gap-[12px] items-start">
        <div>
          {t(
            'overview_error',
            'The overview could not be loaded. Try again, or check that you have two or more workspaces.'
          )}
        </div>
        <button
          type="button"
          onClick={() => mutate()}
          className="px-[16px] py-[8px] border border-tableBorder rounded-[8px] hover:text-newTextColor cursor-pointer"
        >
          {t('overview_retry', 'Try again')}
        </button>
      </div>
    );
  }

  const rows = data?.workspaces || [];

  if (!rows.length) {
    return (
      <div className="flex flex-col gap-[12px]">
        <div>{t('overview_empty', 'You have no workspaces to show.')}</div>
      </div>
    );
  }

  const header = 'text-start font-[500] px-[12px] py-[10px] whitespace-nowrap';
  const cell = 'px-[12px] py-[10px] whitespace-nowrap';

  return (
    <div className="flex flex-col gap-[12px]">
      <div className="text-[13px] text-customColor18">
        {t(
          'overview_subtitle',
          'Every workspace you belong to. Select a row to open it.'
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr className="border-b border-tableBorder">
              <th className={header}>{t('overview_col_workspace', 'Workspace')}</th>
              <th className={header}>{t('overview_col_plan', 'Plan')}</th>
              <th className={header}>{t('overview_col_channels', 'Channels')}</th>
              <th className={header}>
                {t('overview_col_disconnected', 'Disconnected')}
              </th>
              <th className={header}>{t('overview_col_next', 'Next post')}</th>
              <th className={header}>
                {t('overview_col_published', 'Published (7 days)')}
              </th>
              <th className={header}>
                {t('overview_col_failed', 'Failed (24 hours)')}
              </th>
              <th className={header}>{t('overview_col_drafts', 'Drafts')}</th>
              <th className={header}>{t('overview_col_ideas', 'New ideas')}</th>
              <th className={header}>
                {t('overview_col_wins', 'Own wins (7 days)')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isCurrent = row.id === user?.orgId;
              return (
                <tr
                  key={row.id}
                  tabIndex={0}
                  role="link"
                  onClick={open(row.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      open(row.id)();
                    }
                  }}
                  className={clsx(
                    'border-b border-tableBorder cursor-pointer hover:bg-boxHover focus-visible:bg-boxHover outline-none',
                    isCurrent && 'bg-boxHover'
                  )}
                >
                  <td className={cell}>
                    <span className="font-[500]">{row.name}</span>
                    {isCurrent && (
                      <span className="text-customColor18">
                        {' '}
                        ({t('overview_current', 'current')})
                      </span>
                    )}
                  </td>
                  <td className={cell}>{planDisplayName(row.plan)}</td>
                  <td className={cell}>{row.channels}</td>
                  <td className={cell}>
                    {row.disconnectedChannels > 0 ? (
                      <Problem>{row.disconnectedChannels}</Problem>
                    ) : (
                      0
                    )}
                  </td>
                  <td className={cell}>
                    {row.nextScheduledAt
                      ? formatNextPost(row.nextScheduledAt, t)
                      : t('overview_none_scheduled', 'Nothing scheduled')}
                  </td>
                  <td className={cell}>{row.publishedLast7Days}</td>
                  <td className={cell}>
                    {row.failedLast24Hours > 0 ? (
                      <Problem>{row.failedLast24Hours}</Problem>
                    ) : (
                      0
                    )}
                  </td>
                  <td className={cell}>{row.drafts}</td>
                  <td className={cell}>{row.newIdeas ?? 0}</td>
                  <td className={cell}>{row.ownWinsLast7Days ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
