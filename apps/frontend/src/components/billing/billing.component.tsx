'use client';

import { useCallback, useEffect } from 'react';
import useSWR from 'swr';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { MainBillingComponent } from './main.billing.component';
import { PlanManagedOnWeb } from '@gitroom/frontend/components/mobile/plan.managed';
import { useIsNativeApp } from '@gitroom/frontend/components/mobile/native.app';

export const BillingComponent = () => {
  const isNativeApp = useIsNativeApp();
  if (isNativeApp) {
    // App Store 3.1.1 / Play billing: no plans, prices or checkout in the app
    return <PlanManagedOnWeb />;
  }
  return <BillingInner />;
};
const BillingInner = () => {
  const fetch = useFetch();
  const load = useCallback(async (path: string) => {
    return await (await fetch(path)).json();
  }, []);
  const { isLoading: isLoadingTier, data: tiers } = useSWR(
    '/user/subscription/tiers',
    load
  );
  const { isLoading: isLoadingSubscription, data: subscription } = useSWR(
    '/user/subscription',
    load
  );
  if (isLoadingSubscription || isLoadingTier) {
    return <LoadingComponent />;
  }
  return <MainBillingComponent sub={subscription?.subscription} />;
};
