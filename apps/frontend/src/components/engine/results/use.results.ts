'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export interface OutcomeCell {
  ageHours: number;
  status: 'OK' | 'NO_NUMBERS' | 'ERROR' | 'MISSED';
  reason: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  metric: 'views' | 'likes' | 'engagements' | null;
  ratio: number | null;
  baselineN: number | null;
  ownWin: boolean;
}

export interface ResultChannel {
  id: string;
  name: string;
  picture: string | null;
  providerIdentifier: string;
  customerId: string | null;
}

export interface ResultPost {
  postId: string;
  content: string;
  publishDate: string;
  releaseURL: string | null;
  channel: ResultChannel;
  outcomes: OutcomeCell[];
  // Instagram/Facebook stories: no lasting views, never compared
  isStory?: boolean;
  // TikTok posts finished in the TikTok app: no numbers can be read
  postedOutside?: boolean;
  comparison: {
    ageHours: number;
    metric: 'views' | 'likes' | 'engagements' | null;
    ratio: number | null;
    value: number | null;
    baselineMedian: number | null;
    baselineN: number | null;
  } | null;
  ownWin: boolean;
}

export interface ResultWin {
  postId: string;
  content: string;
  channel: ResultChannel;
  ageHours: number;
  metric: 'views' | 'likes' | 'engagements' | null;
  value: number | null;
  ratio: number | null;
  baselineN: number | null;
}

export const useResults = (params: {
  days: number;
  integrationId: string;
  customer: string;
}) => {
  const fetch = useFetch();
  const load = useCallback(async (path: string) => {
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error('Could not load results');
    }
    return (await response.json()) as {
      posts: ResultPost[];
      nextCursor: string | null;
    };
  }, []);
  const query = new URLSearchParams({ days: String(params.days) });
  if (params.integrationId) {
    query.set('integrationId', params.integrationId);
  }
  if (params.customer) {
    query.set('customer', params.customer);
  }
  return useSWR(`/results?${query.toString()}`, load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
};

export const useResultWins = () => {
  const fetch = useFetch();
  const load = useCallback(async (path: string) => {
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error('Could not load wins');
    }
    return (await response.json()) as { wins: ResultWin[] };
  }, []);
  return useSWR('/results/wins?days=7', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
};
