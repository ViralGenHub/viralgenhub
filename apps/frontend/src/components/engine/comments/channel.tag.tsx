'use client';

import { FC, useCallback } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import {
  channelLabel,
  waitsForYoutubeApproval,
} from '@gitroom/frontend/components/engine/comments/comments.view';

// platform icon, channel name and platform name, as shown everywhere on Comments
export const ChannelTag: FC<{
  channel: { name: string; providerIdentifier: string };
}> = ({ channel }) => (
  <span className="inline-flex items-center gap-[6px]">
    <PlatformIcon
      identifier={channel.providerIdentifier}
      size={16}
      alt=""
      className="w-[16px] h-[16px] rounded-full"
    />
    <span>{channelLabel(channel)}</span>
  </span>
);

// what to show for an error that came back from the platform
export const usePlatformMessage = () => {
  const t = useT();
  return useCallback(
    (provider: string, message: string) =>
      waitsForYoutubeApproval(provider, message)
        ? t(
            'comments_youtube_approval',
            'Reading YouTube comments is waiting for Google’s approval'
          )
        : message,
    [t]
  );
};
