'use client';

import { FC } from 'react';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { FollowupMenu } from '@gitroom/frontend/components/engine/results/followup.menu';
import { ResultWin } from '@gitroom/frontend/components/engine/results/use.results';

export const OwnWinCard: FC<{ win: ResultWin }> = ({ win }) => {
  const t = useT();
  return (
    <div className="flex flex-col gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[16px]">
      <div className="flex items-center gap-[8px]">
        <PlatformIcon identifier={win.channel.providerIdentifier} size={20} />
        <div className="line-clamp-2 text-[14px]">{win.content}</div>
      </div>
      <div className="text-[13px]">
        {t('results_ratio', '{{x}}x your {{platform}} median (n={{n}})', {
          x: win.ratio,
          platform: win.channel.name,
          n: win.baselineN,
        })}{' '}
        ({win.ageHours} h)
      </div>
      <FollowupMenu postId={win.postId} />
    </div>
  );
};
