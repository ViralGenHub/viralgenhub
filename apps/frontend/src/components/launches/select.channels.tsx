'use client';

import React, { FC, useMemo } from 'react';
import { uniqBy } from 'lodash';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Check } from '@gitroom/frontend/components/launches/tags.component';
import {
  ChannelFilterDropdown,
  ChannelGroupedList,
} from '@gitroom/frontend/components/launches/channel.filter';

export const SelectChannels: FC<{
  list?: boolean;
}> = ({ list }) => {
  const { integrations, customer, selectedChannels, setSelectedChannels } =
    useCalendar();
  const t = useT();

  const channels = useMemo(
    () =>
      integrations.filter((i) => !customer || i.customer?.id === customer),
    [integrations, customer]
  );

  const selectedIds = selectedChannels ?? channels.map((c) => c.id);
  const allSelected = channels.every((c) => selectedIds.includes(c.id));

  const toggleAll = () => setSelectedChannels(allSelected ? [] : null);

  const next = (ids: string[]) =>
    setSelectedChannels(ids.length === channels.length ? null : ids);

  const toggle = (id: string) =>
    next(
      selectedIds.includes(id)
        ? selectedIds.filter((s) => s !== id)
        : [...selectedIds, id]
    );

  const toggleGroup = (ids: string[], select: boolean) =>
    next(
      select
        ? Array.from(new Set([...selectedIds, ...ids]))
        : selectedIds.filter((id) => !ids.includes(id))
    );

  if (channels.length <= 1) {
    return null;
  }

  if (list) {
    // the customers are listed above the channels when there are any
    const hasCustomers =
      uniqBy(integrations, (i) => i?.customer?.id).length > 1;
    return (
      <div className="flex flex-col gap-[4px]">
        {hasCustomers && (
          <div className="text-[14px] font-[600] text-textItemBlur">
            {t('channels', 'Channels')}
          </div>
        )}
        <div
          onClick={toggleAll}
          className="flex items-center gap-[12px] py-[8px] cursor-pointer select-none"
        >
          <div className="flex-1 text-[14px] font-[600]">
            {t('select_all', 'Select all')}
          </div>
          <Check onChange={() => {}} value={allSelected} />
        </div>
        <ChannelGroupedList
          integrations={channels}
          selectedIds={selectedIds}
          multiple
          size="regular"
          onToggle={toggle}
          onToggleGroup={toggleGroup}
        />
      </div>
    );
  }

  return (
    <ChannelFilterDropdown
      multiple
      integrations={channels}
      value={selectedChannels}
      onChange={setSelectedChannels}
      tooltip={t('select_channels_tooltip', 'Select Channels')}
    />
  );
};
