'use client';

import { FC, useCallback, useMemo } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { AssistantMessage, AssistantMessageProps } from '@copilotkit/react-ui';
import { showChannelNames } from '@gitroom/nestjs-libraries/ai/google.data';

type Channel = { id: string; name: string; identifier: string };

// The same list, under the same key, as the channel menu on the left.
export const useChannels = (): Channel[] => {
  const fetch = useFetch();
  const load = useCallback(
    async () => (await (await fetch('/integrations/list')).json()).integrations,
    []
  );
  const { data } = useSWR('integrations', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
    fallbackData: [],
  });
  return data || [];
};

const escapeMarkdown = (name: string) => name.replace(/[\\`*_[\]<>~|#&]/g, '\\$&');

export const AssistantMessageWithNames: FC<AssistantMessageProps> = (props) => {
  const channels = useChannels();
  const { message } = props;
  const shown = useMemo(
    () =>
      message && typeof message.content === 'string'
        ? {
            ...message,
            content: showChannelNames(message.content, channels, escapeMarkdown),
          }
        : message,
    [message, message?.content, channels]
  );
  return <AssistantMessage {...props} message={shown} />;
};
