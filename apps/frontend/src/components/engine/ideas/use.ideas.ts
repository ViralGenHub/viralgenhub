'use client';

import useSWR from 'swr';
import { useCallback } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { IdeaItem } from '@gitroom/frontend/components/engine/ideas/idea.view';

export type IdeasQuery = {
  customer?: string;
  platform?: string;
  sort?: 'score' | 'expiry';
};

export const useIdeas = (q: IdeasQuery) => {
  const fetch = useFetch();
  const load = useCallback(
    async (path: string) => {
      const res = await fetch(path);
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      return (await res.json()) as { ideas: IdeaItem[]; nextCursor: string | null };
    },
    [fetch]
  );
  const params = new URLSearchParams({ limit: '100' });
  if (q.customer) params.set('customer', q.customer);
  if (q.platform) params.set('platform', q.platform);
  if (q.sort) params.set('sort', q.sort);
  return useSWR(`/ideas?${params.toString()}`, load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
};

export const useIdeaCustomers = () => {
  const fetch = useFetch();
  const load = useCallback(
    async (path: string) =>
      (await (await fetch(path)).json()) as { id: string; name: string }[],
    [fetch]
  );
  return useSWR('/integrations/customers', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
};
