'use client';

import React, { FC, useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import copy from 'copy-to-clipboard';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { EngineLockedCard } from '@gitroom/frontend/components/engine/locked.card';
import { HookCard } from '@gitroom/frontend/components/engine/hooks/hook.card';
import {
  categoryLabel,
  HookItem,
  hooksQueryString,
  HooksResponse,
  HookSort,
} from '@gitroom/frontend/components/engine/hooks/hooks.view';

const selectClass =
  'h-[36px] px-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor text-[13px]';

const useDebounced = <T,>(value: T, ms: number) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
};

const Skeleton: FC = () => (
  <div className="grid grid-cols-3 mobile:grid-cols-1 gap-[12px]" aria-busy="true">
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <div
        key={i}
        className="h-[150px] rounded-[12px] border border-newTableBorder bg-newBgColor animate-pulse"
      />
    ))}
  </div>
);

export const HooksLibrary: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const user = useUser();

  const [category, setCategory] = useState('');
  const [platform, setPlatform] = useState('');
  const [search, setSearch] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);
  const [sort, setSort] = useState<HookSort>('outlier');
  const [extra, setExtra] = useState<HookItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const q = useDebounced(search, 300);

  const load = useCallback(
    async (path: string) => {
      const res = await fetch(path);
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      return (await res.json()) as HooksResponse;
    },
    [fetch]
  );

  const key = `/hooks?${hooksQueryString({ category, platform, q, saved: savedOnly, sort })}`;
  const { data, error, isLoading, mutate } = useSWR(key, load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });

  // a new filter starts the list again
  useEffect(() => {
    setExtra([]);
    setCursor(null);
  }, [key]);

  const nextCursor = cursor !== null ? cursor : data?.nextCursor || null;
  const hooks: HookItem[] = [...(data?.hooks || []), ...extra];

  const more = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const r = await load(
        `/hooks?${hooksQueryString({ category, platform, q, saved: savedOnly, sort, cursor: nextCursor })}`
      );
      setExtra((e) => [...e, ...r.hooks]);
      setCursor(r.nextCursor || '');
    } catch {
      toaster.show(t('hooks_load_error', 'Could not load hooks'), 'warning');
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, load, category, platform, q, savedOnly, sort, toaster, t]);

  const onCopy = useCallback(
    (h: HookItem) => {
      copy(h.formula);
      toaster.show(t('hooks_copied', 'Copied'), 'success');
    },
    [toaster, t]
  );

  const onToggleSaved = useCallback(
    async (h: HookItem) => {
      const saved = !h.saved;
      const flip = (list: HookItem[]) =>
        list.map((x) => (x.id === h.id ? { ...x, saved } : x));
      // optimistic: flip now, roll back if the request fails
      setExtra(flip);
      mutate((d) => (d ? { ...d, hooks: flip(d.hooks) } : d), false);
      try {
        const res = await fetch(`/hooks/${h.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ saved }),
        });
        if (!res.ok) {
          throw new Error(String(res.status));
        }
      } catch {
        const back = (list: HookItem[]) =>
          list.map((x) => (x.id === h.id ? { ...x, saved: h.saved } : x));
        setExtra(back);
        mutate((d) => (d ? { ...d, hooks: back(d.hooks) } : d), false);
        toaster.show(t('hooks_save_error', 'Could not save the hook'), 'warning');
      }
    },
    [fetch, mutate, toaster, t]
  );

  const engineUi = (user as any)?.engineUi;
  if (!engineUi?.ideas) {
    if (engineUi?.locked?.ideas) {
      return (
        <EngineLockedCard
          feature={t('hooks_library', 'Hook library')}
          text={t(
            'hooks_locked',
            'The hook library is on Creator. See the opening lines that beat their channel, ready to reuse.'
          )}
        />
      );
    }
    return (
      <div className="text-textItemBlur">
        {t('engine_feature_off', 'This feature is not available for your workspace yet.')}
      </div>
    );
  }

  const filtered = !!(category || platform || q.trim() || savedOnly);
  const total = (data?.categories || []).reduce((n, c) => n + c.count, 0);

  return (
    <div className="flex flex-col gap-[16px] flex-1">
      <div className="flex items-baseline gap-[8px]">
        <h2 className="text-[18px] font-[600]">
          {t('hooks_library', 'Hook library')}
        </h2>
        {data && (
          <span className="text-textItemBlur text-[13px]">{total}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-[12px] text-[13px]">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('hooks_search', 'Search hooks')}
          aria-label={t('hooks_search', 'Search hooks')}
          className={clsx(selectClass, 'min-w-[200px]')}
        />
        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          aria-label={t('hooks_platform', 'Platform')}
          className={selectClass}
        >
          <option value="">{t('hooks_all_platforms', 'All platforms')}</option>
          {(data?.platforms || []).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as HookSort)}
          aria-label={t('hooks_sort', 'Sort')}
          className={selectClass}
        >
          <option value="outlier">{t('hooks_sort_best', 'Best performing')}</option>
          <option value="seen">{t('hooks_sort_seen', 'Most seen')}</option>
          <option value="recent">{t('hooks_sort_new', 'Newest')}</option>
        </select>
        <label className="flex items-center gap-[6px]">
          <input
            type="checkbox"
            checked={savedOnly}
            onChange={(e) => setSavedOnly(e.target.checked)}
          />
          {t('hooks_saved_only', 'Saved only')}
        </label>
      </div>

      {!!data?.categories?.length && (
        <div className="flex flex-wrap gap-[8px]" role="group">
          <button
            type="button"
            onClick={() => setCategory('')}
            aria-pressed={!category}
            className={clsx(
              'px-[10px] h-[30px] rounded-full border text-[13px]',
              !category ? 'border-btnPrimary bg-btnPrimary/20 text-newTextColor' : 'border-newTableBorder'
            )}
          >
            {t('hooks_all', 'All')}
          </button>
          {data.categories.map((c) => (
            <button
              key={c.category}
              type="button"
              onClick={() => setCategory(category === c.category ? '' : c.category)}
              aria-pressed={category === c.category}
              className={clsx(
                'px-[10px] h-[30px] rounded-full border text-[13px]',
                category === c.category
                  ? 'border-btnPrimary bg-btnPrimary/20 text-newTextColor'
                  : 'border-newTableBorder'
              )}
            >
              {categoryLabel(c.category)}{' '}
              <span className="text-textItemBlur">{c.count}</span>
            </button>
          ))}
        </div>
      )}

      {error ? (
        <div className="flex flex-col gap-[12px] items-start">
          <div>{t('hooks_error', 'Could not load the hook library.')}</div>
          <button
            type="button"
            onClick={() => mutate()}
            className="h-[36px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600]"
          >
            {t('hooks_retry', 'Try again')}
          </button>
        </div>
      ) : isLoading && !data ? (
        <Skeleton />
      ) : !hooks.length ? (
        <div className="text-textItemBlur text-[14px]">
          {filtered
            ? t('hooks_none_match', 'No hooks match these filters.')
            : t(
                'hooks_empty',
                "No hooks yet. Hooks arrive with the engine's daily run."
              )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 mobile:grid-cols-1 gap-[12px]">
            {hooks.map((h) => (
              <HookCard
                key={h.id}
                hook={h}
                onCopy={onCopy}
                onToggleSaved={onToggleSaved}
              />
            ))}
          </div>
          {nextCursor && (
            <button
              type="button"
              onClick={more}
              disabled={loadingMore}
              className="self-center h-[36px] px-[16px] rounded-[8px] border border-newTableBorder disabled:opacity-60"
            >
              {loadingMore ? t('hooks_loading', 'Loading') : t('hooks_more', 'Show more')}
            </button>
          )}
        </>
      )}
    </div>
  );
};
