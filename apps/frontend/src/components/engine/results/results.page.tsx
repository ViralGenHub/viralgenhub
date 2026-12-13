'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Select } from '@gitroom/react/form/select';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import {
  useResults,
  useResultWins,
} from '@gitroom/frontend/components/engine/results/use.results';
import { ResultsTable } from '@gitroom/frontend/components/engine/results/results.table';
import { channelLabel } from '@gitroom/frontend/components/engine/results/results.format';
import { platformName } from '@gitroom/frontend/components/engine/ideas/idea.view';
import { OwnWinCard } from '@gitroom/frontend/components/engine/results/own.win.card';

const PERIODS = [7, 30, 90];

export const ResultsPage: FC = () => {
  const t = useT();
  const [days, setDays] = useState(30);
  const [integrationId, setIntegrationId] = useState('');
  const { data: integrations } = useIntegrationList();
  const { data, error, isLoading } = useResults({
    days,
    integrationId,
    customer: '',
  });
  const { data: wins } = useResultWins();

  return (
    <div className="flex flex-1 flex-col gap-[16px] rounded-[12px] bg-newBgColorInner p-[20px]">
      <div className="grid grid-cols-2 items-end gap-[12px] md:flex md:justify-end md:gap-[16px]">
        <Select
          label={t('results_col_channel', 'Channel')}
          name="channel"
          disableForm
          hideErrors
          value={integrationId}
          onChange={(e) => setIntegrationId(e.target.value)}
        >
          <option value="">{t('results_filter_all', 'All')}</option>
          {(integrations || []).map((i: any) => (
            <option key={i.id} value={i.id}>
              {channelLabel(i.name, platformName(i.identifier))}
            </option>
          ))}
        </Select>
        <Select
          label={t('results_filter_period', 'Period')}
          name="period"
          disableForm
          hideErrors
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t('results_period_days', 'Last {{days}} days', { days: p })}
            </option>
          ))}
        </Select>
      </div>

      {!!wins?.wins?.length && (
        <div className="flex flex-col gap-[8px]">
          <h2 className="text-[16px]">
            {t('results_wins_title', 'Own wins this week')} ({wins.wins.length})
          </h2>
          <div className="grid gap-[12px] lg:grid-cols-2">
            {wins.wins.map((win) => (
              <OwnWinCard key={win.postId} win={win} />
            ))}
          </div>
        </div>
      )}

      {isLoading && <LoadingComponent />}
      {error && (
        <div className="text-red-400">
          {t('results_error', 'Could not load results. Try again.')}
        </div>
      )}
      {data && !data.posts.length && (
        <div className="text-textColor/70">
          {t(
            'results_empty',
            'No results yet. Numbers appear 1 hour after a post is published and fill in at 24 hours, 3 days and 7 days.'
          )}
        </div>
      )}
      {!!data?.posts?.length && <ResultsTable posts={data.posts} />}
    </div>
  );
};
