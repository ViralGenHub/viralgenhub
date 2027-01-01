'use client';

import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { EngineLockedCard } from '@gitroom/frontend/components/engine/locked.card';
import { IdeaCard } from '@gitroom/frontend/components/engine/ideas/idea.card';
import { IdeaDetail } from '@gitroom/frontend/components/engine/ideas/idea.detail.drawer';
import {
  useIdeaCustomers,
  useIdeas,
  useIdeaWarnings,
  useIdeaWorkspaces,
} from '@gitroom/frontend/components/engine/ideas/use.ideas';
import { useIdeaActions } from '@gitroom/frontend/components/engine/ideas/use.idea.actions';
import { IdeasTriage } from '@gitroom/frontend/components/engine/ideas/ideas.triage';
import { HooksLibrary } from '@gitroom/frontend/components/engine/hooks/hooks.library';
import {
  groupByStatus,
  IDEA_COLUMNS,
  IdeaItem,
  IdeasView,
  IDEAS_VIEW_KEY,
  IDEAS_VIEWS,
  IdeaStatus,
  parseIdeasView,
  platformName,
  SCOPE_ALL,
  SCOPE_THIS,
  triageList,
} from '@gitroom/frontend/components/engine/ideas/idea.view';

const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'facebook', 'threads', 'x', 'bluesky'];

const COLUMN_LABEL: Record<IdeaStatus, [string, string]> = {
  NEW: ['ideas_col_new', 'New'],
  APPROVED: ['ideas_col_approved', 'Approved'],
  MADE: ['ideas_col_made', 'Made'],
  POSTED: ['ideas_col_posted', 'Posted'],
  DROPPED: ['ideas_col_dropped', 'Dropped'],
};

const selectClass =
  'h-[36px] px-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor text-[13px]';

export const IdeasBoard: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const modals = useModals();
  const user = useUser();

  const [customer, setCustomer] = useState('');
  const [platform, setPlatform] = useState('');
  const [sort, setSort] = useState<'score' | 'expiry'>('score');
  const [hideExpired, setHideExpired] = useState(false);
  const [tab, setTab] = useState<IdeaStatus>('NEW');
  const [view, setViewState] = useState<IdeasView>('board');
  useEffect(() => {
    setViewState(parseIdeasView(window.localStorage.getItem(IDEAS_VIEW_KEY)));
  }, []);
  const setView = useCallback((v: IdeasView) => {
    setViewState(v);
    window.localStorage.setItem(IDEAS_VIEW_KEY, v);
  }, []);

  const orgId = user?.orgId;
  const { data: spaces, mutate: mutateSpaces } = useIdeaWorkspaces(
    !!(user as any)?.engineUi?.ideas
  );
  const workspaces = useMemo(() => spaces?.workspaces || [], [spaces]);
  // the choice only exists for two or more workspaces with Ideas
  const multi = workspaces.length > 1;
  const [chosen, setScope] = useState(SCOPE_THIS);
  const scope =
    multi && (chosen === SCOPE_ALL || workspaces.some((w) => w.id === chosen))
      ? chosen
      : SCOPE_THIS;

  const {
    data: listed,
    error,
    isLoading,
    mutate,
  } = useIdeas(
    {
      customer: customer || undefined,
      platform: platform || undefined,
      sort,
      scope,
    },
    multi
  );
  // the cross-workspace list carries its own warnings
  const { data: warned, mutate: mutateWarnings } = useIdeaWarnings(
    multi && scope === SCOPE_THIS ? orgId || null : null
  );
  const data = useMemo(
    () =>
      listed && warned
        ? {
            ...listed,
            ideas: listed.ideas.map((i) =>
              warned.warnings[i.id]
                ? { ...i, warning: warned.warnings[i.id] }
                : i
            ),
          }
        : listed,
    [listed, warned]
  );
  const { data: customers } = useIdeaCustomers();
  const reload = useCallback(() => {
    mutate();
    mutateSpaces();
    mutateWarnings();
  }, [mutate, mutateSpaces, mutateWarnings]);
  const {
    busy,
    undo,
    onApprove,
    onMore,
    onDrop,
    onUndo,
    onMarkMade,
    onOpenDraft,
    onSend,
    switchTo,
    made,
    openDraft,
  } = useIdeaActions(reload);

  const sendTargets = useCallback(
    (idea: IdeaItem) =>
      multi
        ? workspaces.filter((w) => w.id !== (idea.workspaceId || orgId))
        : [],
    [multi, workspaces, orgId]
  );

  const grouped = useMemo(
    () => groupByStatus(data?.ideas || [], hideExpired),
    [data, hideExpired]
  );
  const newCount = grouped.NEW.length;
  const triageIdeas = useMemo(
    () => triageList(data?.ideas || [], hideExpired),
    [data, hideExpired]
  );

  const onOpen = useCallback(
    (idea: IdeaItem) => {
      modals.openModal({
        title: idea.topic,
        closeOnClickOutside: true,
        closeOnEscape: true,
        withCloseButton: true,
        classNames: { modal: 'w-[100%] max-w-[640px]' },
        children: (
          <IdeaDetail
            idea={idea}
            sendTargets={sendTargets(idea)}
            onSend={(i, target) => {
              modals.closeAll();
              onSend(i, target);
            }}
            onApprove={(i) => {
              modals.closeAll();
              onApprove(i);
            }}
            onOpenDraft={(i) => {
              modals.closeAll();
              onOpenDraft(i);
            }}
            onDrop={(i, reason) => {
              modals.closeAll();
              onDrop(i, reason);
            }}
          />
        ),
      });
    },
    [modals, t, onApprove, onOpenDraft, onDrop, onSend, sendTargets]
  );

  const engineUi = (user as any)?.engineUi;
  if (!engineUi?.ideas) {
    if (engineUi?.locked?.ideas) {
      return (
        <EngineLockedCard
          feature={t('ideas', 'Ideas')}
          text={t(
            'ideas_locked',
            'Ideas is on Creator. Get a list of what is working in your niche, with a reason for each.'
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

  const chooser = multi && (
    <label className="flex flex-wrap items-center gap-[6px] text-[13px]">
      {t('ideas_ws_label', 'Workspace')}
      <select
        className={clsx(selectClass, 'max-w-full')}
        value={scope}
        onChange={(e) => setScope(e.target.value)}
      >
        <option value={SCOPE_THIS}>
          {t('ideas_ws_this', 'This workspace')}
        </option>
        <option value={SCOPE_ALL}>
          {t('ideas_ws_all', 'All workspaces')}
        </option>
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </label>
  );

  if (isLoading && !data) {
    return <LoadingComponent />;
  }

  if (error) {
    return (
      <div className="flex flex-col gap-[12px] items-start">
        {chooser}
        <div>{t('ideas_load_error', 'Could not load ideas. Try again.')}</div>
        <button
          type="button"
          onClick={reload}
          className="h-[36px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600]"
        >
          {t('ideas_retry', 'Retry')}
        </button>
      </div>
    );
  }

  const noIdeasAtAll = !data?.ideas?.length && !customer && !platform;
  if (noIdeasAtAll && !multi) {
    const isStaff =
      !!(user as any)?.admin ||
      (user as any)?.role === 'ADMIN' ||
      (user as any)?.role === 'SUPERADMIN';
    return (
      <div className="flex flex-col gap-[8px] text-[14px] max-w-[640px]">
        <div>
          {t(
            'ideas_empty_v2',
            'Ideas arrive here from the idea engine, which watches other creators in this brand\'s niche and sends the videos that beat their usual numbers. It is switched on per workspace.'
          )}
        </div>
        {isStaff && (
          <div className="text-textItemBlur">
            {t(
              'ideas_empty_staff',
              'Ask your ViralGenHub contact to switch it on for this workspace'
            )}
          </div>
        )}
      </div>
    );
  }

  const column = (status: IdeaStatus) => {
    const items = grouped[status];
    const [key, label] = COLUMN_LABEL[status];
    return (
      <div key={status} className="flex flex-col gap-[8px] min-w-0">
        <div className="font-[600] text-[14px]">
          {t(key, label)} ({items.length})
        </div>
        {!items.length && (
          <div className="text-textItemBlur text-[13px]">
            {t('ideas_empty_column', 'Nothing here.')}
          </div>
        )}
        {items.map((idea) => (
          <IdeaCard
            key={idea.id}
            idea={idea}
            busy={busy === idea.id}
            onApprove={onApprove}
            onMore={onMore}
            onDrop={onDrop}
            onMarkMade={onMarkMade}
            onOpen={onOpen}
            onOpenDraft={onOpenDraft}
            sendTargets={sendTargets(idea)}
            onSend={onSend}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-[16px] flex-1 min-h-0">
      {view !== 'hooks' && chooser}
      <div
        role="tablist"
        aria-label={t('ideas_view_switch', 'Ideas view')}
        className="flex gap-[6px]"
      >
        {IDEAS_VIEWS.map(([value, key, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={view === value}
            onClick={() => setView(value)}
            className={clsx(
              'h-[34px] px-[14px] rounded-[8px] text-[13px] border border-newTableBorder focus-visible:ring-2 focus-visible:ring-btnPrimary',
              view === value && 'bg-btnPrimary text-white'
            )}
          >
            {t(key, label)}
          </button>
        ))}
      </div>
      {view === 'hooks' && <HooksLibrary />}

      {view !== 'hooks' && (
      <div className="flex flex-wrap items-center gap-[12px] text-[13px]">
        {scope === SCOPE_THIS && (customers?.length || 0) > 1 && (
          <label className="flex items-center gap-[6px]">
            {t('ideas_filter_brand', 'Brand')}
            <select
              className={selectClass}
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
            >
              <option value="">{t('ideas_all', 'All')}</option>
              {customers?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-[6px]">
          {t('ideas_filter_platform', 'Platform')}
          <select
            className={selectClass}
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            <option value="">{t('ideas_all', 'All')}</option>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {platformName(p)}
              </option>
            ))}
          </select>
        </label>
        {view === 'board' && (
        <label className="flex items-center gap-[6px]">
          <select
            className={selectClass}
            value={sort}
            onChange={(e) => setSort(e.target.value as 'score' | 'expiry')}
          >
            <option value="score">{t('ideas_sort_score', 'Score')}</option>
            <option value="expiry">{t('ideas_sort_expiry', 'Expires soon')}</option>
          </select>
        </label>
        )}
        <label className="flex items-center gap-[6px]">
          <input
            type="checkbox"
            checked={hideExpired}
            onChange={(e) => setHideExpired(e.target.checked)}
          />
          {t('ideas_hide_expired', 'Hide expired')}
        </label>
        {view === 'board' && (
          <div className="ms-auto text-textItemBlur">
            {t('ideas_count_new', '{{count}} new', { count: newCount })}
          </div>
        )}
      </div>
      )}

      {view !== 'hooks' && undo && (
        <div className="flex items-center gap-[12px] p-[8px] rounded-[8px] border border-newTableBorder text-[13px]">
          <span>{t('ideas_dropped_note', 'Idea dropped.')}</span>
          <button type="button" className="underline" onClick={() => onUndo()}>
            {t('ideas_undo', 'Undo')}
          </button>
        </div>
      )}

      {view !== 'hooks' && made && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-[12px] p-[8px] rounded-[8px] border border-newTableBorder text-[13px]"
        >
          <span>{made.text}</span>
          <button
            type="button"
            className="underline"
            onClick={() =>
              made.elsewhere
                ? switchTo(made.elsewhere)
                : openDraft(made.group)
            }
          >
            {made.elsewhere
              ? t('ideas_ws_switch_open', 'Switch to {{workspace}} to open it', {
                  workspace: made.elsewhere.name,
                })
              : t('ideas_open_draft', 'Open draft')}
          </button>
        </div>
      )}

      {view === 'triage' && (
        <IdeasTriage
          ideas={triageIdeas}
          busy={busy}
          canUndo={!!undo}
          onApprove={onApprove}
          onDrop={onDrop}
          onUndo={onUndo}
          onOpenSheet={onOpen}
          onBoard={() => setView('board')}
          sendTargets={sendTargets}
          onSend={onSend}
        />
      )}

      {view === 'board' && (
        <>
      {/* desktop: five columns */}
      <div className="grid grid-cols-5 gap-[12px] mobile:hidden">
        {IDEA_COLUMNS.map(column)}
      </div>

      {/* mobile: status tabs and one list */}
      <div className="hidden mobile:flex flex-col gap-[12px]">
        <div className="flex gap-[6px] overflow-x-auto">
          {IDEA_COLUMNS.map((s) => {
            const [key, label] = COLUMN_LABEL[s];
            return (
              <button
                key={s}
                type="button"
                onClick={() => setTab(s)}
                className={clsx(
                  'h-[34px] px-[12px] rounded-[8px] whitespace-nowrap text-[13px] border border-newTableBorder',
                  tab === s && 'bg-btnPrimary text-white'
                )}
              >
                {t(key, label)} ({grouped[s].length})
              </button>
            );
          })}
        </div>
        {column(tab)}
      </div>
        </>
      )}
    </div>
  );
};
