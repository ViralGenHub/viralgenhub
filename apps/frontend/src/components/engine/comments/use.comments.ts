'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export interface InboxComment {
  id: string;
  authorName: string | null;
  text: string | null;
  isOurs: boolean;
  category: string;
  liked: boolean;
  commentedAt: string;
  translation: string | null;
  suggestion: string | null;
  suggestionNote: string | null;
}

export interface InboxThread {
  threadId: string;
  channel: {
    id: string;
    name: string;
    picture: string | null;
    providerIdentifier: string;
  };
  post: { id: string; content: string; releaseURL: string | null } | null;
  category: string;
  answered: boolean;
  comments: InboxComment[];
}

// Throws the server's code so the screen can say something useful.
export const useJsonRequest = () => {
  const fetch = useFetch();
  return useCallback(async (path: string, body?: object) => {
    const response = await fetch(
      path,
      body ? { method: 'POST', body: JSON.stringify(body) } : undefined
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        data?.message || data?.code || 'We could not reach the server. Please try again in a minute.'
      );
    }
    return data;
  }, []);
};

export const useCommentChannels = () => {
  const request = useJsonRequest();
  return useSWR<InboxThread['channel'][]>('/comments/channels', request, {
    revalidateOnFocus: false,
  });
};

export const useInbox = (integrationId: string, category: string) => {
  const request = useJsonRequest();
  const query = new URLSearchParams();
  if (integrationId) {
    query.set('integrationId', integrationId);
  }
  if (category) {
    query.set('category', category);
  }
  return useSWR<{ threads: InboxThread[] }>(
    `/comments?${query.toString()}`,
    request,
    { revalidateOnFocus: false }
  );
};
