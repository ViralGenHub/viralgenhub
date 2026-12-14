'use client';

import { FC, ReactNode } from 'react';
import clsx from 'clsx';
import ImageWithFallback from '@gitroom/react/helpers/image.with.fallback';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { platformName } from '@gitroom/frontend/components/launches/platform.name';
import { Integrations } from '@gitroom/frontend/components/launches/calendar.context';

export type ChannelRowIntegration = Pick<
  Integrations,
  'id' | 'name' | 'identifier' | 'picture'
> & {
  display?: string;
  disabled?: boolean;
  refreshNeeded?: boolean;
};

// "<Platform> · <handle>"; the handle is left out when empty or the same as the name
export const channelSubtitle = (i: ChannelRowIntegration) => {
  const platform = platformName(i.identifier);
  const display = (i.display || '').trim();
  const same =
    display.toLowerCase() === (i.name || '').trim().toLowerCase() ||
    display.replace(/^@/, '').toLowerCase() ===
      (i.name || '').trim().replace(/^@/, '').toLowerCase();
  return display && !same ? `${platform} · ${display}` : platform;
};

export const PlatformBadge: FC<{ identifier: string; size?: number }> = ({
  identifier,
  size = 16,
}) => (
  <PlatformIcon
    identifier={identifier}
    size={size}
    className="rounded-[4px] absolute z-10 bottom-0 -end-[5px] min-w-[16px] min-h-[16px]"
    alt={identifier}
  />
);

export const ChannelRow: FC<{
  integration: ChannelRowIntegration;
  selected?: boolean;
  onClick?: () => void;
  size?: 'compact' | 'regular';
  trailing?: ReactNode;
  className?: string;
}> = ({
  integration,
  selected,
  onClick,
  size = 'regular',
  trailing,
  className,
}) => {
  const t = useT();
  const px = size === 'compact' ? 28 : 40;
  const needsReconnect = !!integration.refreshNeeded || !!integration.disabled;
  return (
    <div
      onClick={onClick}
      data-selected={selected ? 'true' : undefined}
      className={clsx(
        'flex items-center select-none min-w-0',
        size === 'compact' ? 'gap-[10px] py-[6px]' : 'gap-[12px] py-[8px]',
        onClick && 'cursor-pointer',
        className
      )}
    >
      <div className="relative shrink-0">
        <ImageWithFallback
          fallbackSrc="/no-picture.jpg"
          src={integration.picture || '/no-picture.jpg'}
          className="rounded-[8px]"
          style={{ minWidth: px, minHeight: px, width: px, height: px }}
          alt={integration.identifier}
          width={px}
          height={px}
        />
        <PlatformBadge identifier={integration.identifier} />
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div
          className={clsx(
            'truncate font-[600]',
            size === 'compact' ? 'text-[13px]' : 'text-[14px]',
            needsReconnect && 'opacity-70'
          )}
        >
          {integration.name}
        </div>
        <div className="truncate text-[12px] text-customColor18">
          {channelSubtitle(integration)}
        </div>
      </div>
      {needsReconnect && (
        <span className="shrink-0 rounded-[6px] border border-red-400/60 px-[6px] py-[1px] text-[11px] text-red-400">
          {t('channel_reconnect', 'Reconnect')}
        </span>
      )}
      {trailing}
    </div>
  );
};
