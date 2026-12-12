'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

// Server-side decision: 2+ workspaces and a platform admin or PREVIEW_ORGS
// workspace. The env list itself never reaches the browser.
export const useOverviewEnabled = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    const res = await fetch('/user/overview/enabled');
    return res.ok ? ((await res.json()) as { enabled: boolean }) : { enabled: false };
  }, []);
  const { data } = useSWR('overview-enabled', load, {
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });
  return !!data?.enabled;
};
