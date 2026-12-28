'use client';

import useSWR from 'swr';
import { useCallback } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  IdeaItem,
  IdeaWorkspace,
  SCOPE_ALL,
  SCOPE_THIS,
  SisterWarning,
} from '@gitroom/frontend/components/engine/ideas/idea.view';

export type IdeasQuery = {
  customer?: string;
  platform?: string;
  sort?: 'score' | 'expiry';
  scope?: string;
};

const useJson = <T,>(path: string | null) => {
  const fetch = useFetch();
  const load = useCallback(
    async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      return (await res.json()) as T;
    },
    [fetch]
  );
  return useSWR(path, load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
};

// the workspaces where this person has Ideas, with their new-idea counts
export const useIdeaWorkspaces = (enabled = true) =>
  useJson<{ workspaces: IdeaWorkspace[] }>(
    enabled ? '/idea-workspaces' : null
  );

export const useIdeaWarnings = (workspaceId: string | null) =>
  useJson<{ warnings: Record<string, SisterWarning> }>(
    workspaceId ? `/idea-workspaces/${workspaceId}/warnings` : null
  );

export const useIdeas = (q: IdeasQuery, keepPreviousData = false) => {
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
  const across = !!q.scope && q.scope !== SCOPE_THIS;
  // a brand (customer) belongs to one workspace
  if (q.customer && !across) params.set('customer', q.customer);
  if (q.platform) params.set('platform', q.platform);
  if (q.sort) params.set('sort', q.sort);
  if (across && q.scope !== SCOPE_ALL) params.set('workspace', q.scope!);
  const path = across ? '/idea-workspaces/ideas' : '/ideas';
  return useSWR(`${path}?${params.toString()}`, load, {
    keepPreviousData,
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
