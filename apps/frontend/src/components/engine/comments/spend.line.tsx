'use client';

import { FC } from 'react';
import useSWR from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useJsonRequest } from '@gitroom/frontend/components/engine/comments/use.comments';

interface Spend {
  suggestions: number;
  upTo: boolean;
  usd: number | null;
  averageUsd: number | null;
}

// This month's AI cost for suggested replies, in small text.
export const SpendLine: FC = () => {
  const t = useT();
  // set only for workspaces the server will answer
  const shown = !!useUser()?.engineUi?.commentSpend;
  const request = useJsonRequest();
  const { data } = useSWR<Spend>(shown ? '/comments/usage' : null, request);
  if (!data) {
    return null;
  }
  const upTo = data.upTo ? `${t('comments_spend_up_to', 'up to')} ` : '';
  return (
    <div className="text-[12px] text-textItemBlur">
      {t('comments_spend', 'Suggestion cost this month')}:{' '}
      {data.usd === null
        ? t('comments_spend_unknown', 'cost unknown')
        : `${upTo}$${data.usd.toFixed(2)}`}
      {data.averageUsd !== null &&
        ` · ${upTo}$${data.averageUsd.toFixed(4)} ${t('comments_spend_each', 'per suggestion on average')}`}
    </div>
  );
};
