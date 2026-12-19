'use client';

import { FC } from 'react';
import { PlanManagedOnWeb } from '@gitroom/frontend/components/mobile/plan.managed';
import { useIsNativeApp } from '@gitroom/frontend/components/mobile/native.app';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Shared "this feature is on a higher plan" card (same look as the inline
// block in settings.component.tsx), for the engine pages and the Brand tab.
export const EngineLockedCard: FC<{
  feature: string;
  text: string;
}> = ({ feature, text }) => {
  const t = useT();
  const isNativeApp = useIsNativeApp();
  return (
    <div
      className="flex flex-col gap-[12px] p-[24px] rounded-[12px] border border-newTableBorder bg-newBgColor"
      data-testid="engine-locked-card"
    >
      <div className="text-[18px] font-[600]">
        {t('locked_feature_title', '{{feature}} is on a higher plan', {
          feature,
        })}
      </div>
      <div className="text-[14px] text-textItemBlur">{text}</div>
      {isNativeApp ? (
        <PlanManagedOnWeb />
      ) : (
        <div>
          <a
            href="/billing"
            className="inline-flex h-[40px] px-[16px] items-center rounded-[8px] bg-btnPrimary text-white text-[14px] font-[600]"
          >
            {t('see_plans', 'See plans')}
          </a>
        </div>
      )}
    </div>
  );
};
