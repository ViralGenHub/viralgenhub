'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Inside the native app there is no purchase, upgrade or checkout button and
// no price (App Store 3.1.1, Play billing): just this sentence.
export const PlanManagedOnWeb: FC<{ className?: string }> = ({ className }) => {
  const t = useT();
  return (
    <div
      className={clsx('text-[14px] text-newTextColor', className)}
      data-testid="plan-managed-on-web"
    >
      {t('mobile_plan_managed_on_web', 'Your plan is managed on the web.')}
    </div>
  );
};
