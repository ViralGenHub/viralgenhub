'use client';

import React, {
  FC,
  useCallback,
  useMemo,
  useRef,
  useState,
  useEffect,
} from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CheckmarkIcon,
  DropdownArrowIcon,
  FilterIcon,
} from '@gitroom/frontend/components/ui/icons';
import {
  ChannelRow,
  ChannelRowIntegration,
} from '@gitroom/frontend/components/launches/channel.row';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { platformName } from '@gitroom/frontend/components/launches/platform.name';

export type ChannelGroup<T extends ChannelRowIntegration> = {
  identifier: string;
  name: string;
  channels: T[];
};

const needsReconnect = (i: ChannelRowIntegration) =>
  !!i.refreshNeeded || !!i.disabled;

// Groups by platform (A-Z). Inside a group, working channels come first and
// disconnected / refresh-needed ones sort last.
export const groupChannels = <T extends ChannelRowIntegration>(
  list: T[]
): ChannelGroup<T>[] => {
  const map = new Map<string, T[]>();
  for (const i of list) {
    map.set(i.identifier, [...(map.get(i.identifier) || []), i]);
  }
  return Array.from(map.entries())
    .map(([identifier, channels]) => ({
      identifier,
      name: platformName(identifier),
      channels: [...channels].sort(
        (a, b) =>
          Number(needsReconnect(a)) - Number(needsReconnect(b)) ||
          (a.name || '').localeCompare(b.name || '')
      ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

export type GroupState = 'all' | 'some' | 'none';

export const groupState = (ids: string[], selected: Set<string>): GroupState => {
  const n = ids.filter((id) => selected.has(id)).length;
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some';
};

export const TriCheck: FC<{ state: GroupState; onChange: () => void }> = ({
  state,
  onChange,
}) => (
  <div
    role="checkbox"
    aria-checked={state === 'some' ? 'mixed' : state === 'all'}
    onClick={(e) => {
      e.stopPropagation();
      onChange();
    }}
    className={clsx(
      'cursor-pointer text-[10px] font-[500] text-center flex border border-btnSimple rounded-[6px] min-w-[20px] min-h-[20px] w-[20px] h-[20px] justify-center items-center',
      state !== 'none' && 'bg-[#612BD3]'
    )}
  >
    {state === 'all' && <CheckmarkIcon className="text-white" />}
    {state === 'some' && <div className="w-[10px] h-[2px] bg-white rounded" />}
  </div>
);

// Grouped channel list: a header per platform (logo, name, count and, when
// `multiple`, a tri-state checkbox that picks the whole platform) and a
// ChannelRow per channel. Used by the calendar filter (dropdown and phone
// list) and by the results page.
export const ChannelGroupedList: FC<{
  integrations: ChannelRowIntegration[];
  selectedIds: string[];
  multiple?: boolean;
  onToggle: (id: string) => void;
  onToggleGroup?: (ids: string[], select: boolean) => void;
  size?: 'compact' | 'regular';
}> = ({
  integrations,
  selectedIds,
  multiple = true,
  onToggle,
  onToggleGroup,
  size = 'compact',
}) => {
  const groups = useMemo(() => groupChannels(integrations), [integrations]);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  return (
    <div className="flex flex-col">
      {groups.map((g) => {
        const ids = g.channels.map((c) => c.id);
        const state = groupState(ids, selected);
        return (
          <div key={g.identifier} className="flex flex-col">
            <div
              onClick={() => multiple && onToggleGroup?.(ids, state !== 'all')}
              className={clsx(
                'flex items-center gap-[8px] px-[12px] py-[8px] bg-newBgColor/60 text-[12px] font-[600] text-customColor18 uppercase tracking-wide',
                multiple && 'cursor-pointer'
              )}
            >
              <PlatformIcon identifier={g.identifier} size={18} alt="" />
              <span className="flex-1 truncate">{g.name}</span>
              <span className="font-[500] normal-case">{g.channels.length}</span>
              {multiple && (
                <TriCheck
                  state={state}
                  onChange={() => onToggleGroup?.(ids, state !== 'all')}
                />
              )}
            </div>
            {g.channels.map((c) => (
              <ChannelRow
                key={c.id}
                integration={c}
                size={size}
                selected={selected.has(c.id)}
                onClick={() => onToggle(c.id)}
                className="px-[12px] hover:bg-newBgColor"
                trailing={
                  multiple ? (
                    <TriCheck
                      state={selected.has(c.id) ? 'all' : 'none'}
                      onChange={() => onToggle(c.id)}
                    />
                  ) : selected.has(c.id) ? (
                    <CheckmarkIcon />
                  ) : undefined
                }
              />
            ))}
          </div>
        );
      })}
    </div>
  );
};

type MultiProps = {
  multiple: true;
  // null = every channel (no filter)
  value: string[] | null;
  onChange: (value: string[] | null) => void;
};
type SingleProps = {
  multiple?: false;
  // '' = every channel
  value: string;
  onChange: (value: string) => void;
};

export const ChannelFilterDropdown: FC<
  {
    integrations: ChannelRowIntegration[];
    variant?: 'toolbar' | 'field';
    label?: string;
    tooltip?: string;
  } & (MultiProps | SingleProps)
> = (props) => {
  const { integrations, variant = 'toolbar', label, tooltip } = props;
  // typed views of the two modes (narrowing does not reach the closures below)
  const multi = props.multiple ? (props as MultiProps) : null;
  const single = props.multiple ? null : (props as SingleProps);
  const t = useT();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const wrapRef = useRef<HTMLDivElement>(null);

  const allIds = useMemo(() => integrations.map((i) => i.id), [integrations]);
  const selectedIds = multi
    ? multi.value ?? allIds
    : single?.value
      ? [single.value]
      : [];
  const allSelected = multi
    ? allIds.every((id) => selectedIds.includes(id))
    : !single?.value;

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openClose = useCallback(() => {
    if (open) {
      setOpen(false);
      return;
    }
    const r = wrapRef.current?.getBoundingClientRect();
    if (r) {
      setPos({
        top: r.y + r.height,
        left: Math.max(8, Math.min(r.x, window.innerWidth - 310)),
      });
    }
    setOpen(true);
  }, [open]);

  const onToggle = (id: string) => {
    if (single) {
      single.onChange(single.value === id ? '' : id);
      setOpen(false);
      return;
    }
    const cur = multi!.value ?? allIds;
    const next = cur.includes(id) ? cur.filter((s) => s !== id) : [...cur, id];
    multi!.onChange(next.length === allIds.length ? null : next);
  };

  const onToggleGroup = (ids: string[], select: boolean) => {
    if (!multi) {
      return;
    }
    const cur = multi.value ?? allIds;
    const next = select
      ? Array.from(new Set([...cur, ...ids]))
      : cur.filter((id) => !ids.includes(id));
    multi.onChange(next.length === allIds.length ? null : next);
  };

  const toggleAll = () => {
    if (multi) {
      multi.onChange(allSelected ? [] : null);
    } else {
      single?.onChange('');
      setOpen(false);
    }
  };

  const triggerText = allSelected
    ? t('channels_all', 'All channels')
    : multi
      ? t('channels_n_of_total', '{{count}} of {{total}} channels', {
          count: selectedIds.length,
          total: allIds.length,
        })
      : integrations.find((i) => i.id === single?.value)?.name ||
        t('channels_all', 'All channels');

  return (
    <div className="relative select-none z-toolbar" ref={wrapRef}>
      {label && (
        <div className="mb-[6px] text-[14px] font-[500]">{label}</div>
      )}
      <div
        data-tooltip-id={tooltip ? 'tooltip' : undefined}
        data-tooltip-content={tooltip}
        role="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={openClose}
        className={clsx(
          'relative z-[20] cursor-pointer h-[42px] rounded-[8px] px-[12px] gap-[8px] border flex items-center',
          open || !allSelected ? 'border-[#612BD3]' : 'border-newColColor',
          variant === 'field' && 'min-w-[200px] justify-between'
        )}
      >
        {variant === 'toolbar' && <FilterIcon />}
        <span className="truncate text-[14px] max-w-[200px]">{triggerText}</span>
        <DropdownArrowIcon rotated={open} />
      </div>
      {open && (
        <div
          style={pos}
          className="flex flex-col fixed pb-[8px] bg-newBgColorInner menu-shadow min-w-[280px] max-w-[calc(100vw-16px)] max-h-[420px] overflow-y-auto z-menu"
        >
          <div
            onClick={toggleAll}
            className="px-[12px] py-[10px] hover:bg-newBgColor cursor-pointer text-[14px] font-[600] flex items-center gap-[10px]"
          >
            <span className="flex-1">{t('channels_all', 'All channels')}</span>
            {multi ? (
              <TriCheck
                state={allSelected ? 'all' : selectedIds.length ? 'some' : 'none'}
                onChange={toggleAll}
              />
            ) : (
              allSelected && <CheckmarkIcon />
            )}
          </div>
          <ChannelGroupedList
            integrations={integrations}
            selectedIds={selectedIds}
            multiple={!!multi}
            onToggle={onToggle}
            onToggleGroup={onToggleGroup}
          />
        </div>
      )}
    </div>
  );
};
