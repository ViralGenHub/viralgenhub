'use client';

import { FC } from 'react';
import { plainText } from '@gitroom/frontend/components/engine/results/results.format';
import { platformName } from '@gitroom/frontend/components/engine/ideas/idea.view';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { FollowupMenu } from '@gitroom/frontend/components/engine/results/followup.menu';
import { compactNumber } from '@gitroom/frontend/components/engine/results/results.format';
import { ResultWin } from '@gitroom/frontend/components/engine/results/use.results';

export const OwnWinCard: FC<{ win: ResultWin }> = ({ win }) => {
  const t = useT();
  return (
    <div className="flex flex-col gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[16px]">
      <div className="flex items-center gap-[8px]">
        <PlatformIcon identifier={win.channel.providerIdentifier} size={20} />
        <div className="line-clamp-2 text-[14px]">{plainText(win.content)}</div>
      </div>
      <div className="text-[13px]">
        {t(
          'results_win_at',
          'At {{age}} h: {{value}} {{unit}}, {{x}}x your {{platform}} median (n={{n}})',
          {
            age: win.ageHours,
            value: compactNumber(win.value),
            unit:
              win.metric === 'likes'
                ? t('results_unit_likes', 'likes')
                : win.metric === 'engagements'
                  ? t('results_unit_engagements', 'engagements')
                  : t('results_unit_views', 'views'),
            x: win.ratio,
            platform: platformName(win.channel.providerIdentifier),
            n: win.baselineN,
          }
        )}
      </div>
      <FollowupMenu postId={win.postId} />
    </div>
  );
};
