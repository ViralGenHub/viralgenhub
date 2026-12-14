'use client';

import React, { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { EngineLockedCard } from '@gitroom/frontend/components/engine/locked.card';
import { IdeaCard } from '@gitroom/frontend/components/engine/ideas/idea.card';
import { IdeaDetail } from '@gitroom/frontend/components/engine/ideas/idea.detail.drawer';
import {
  useIdeaCustomers,
  useIdeas,
} from '@gitroom/frontend/components/engine/ideas/use.ideas';
import { useOpenDraft } from '@gitroom/frontend/components/engine/ideas/use.open.draft';
import {
  groupByStatus,
  IDEA_COLUMNS,
  IdeaItem,
  IdeaStatus,
  platformName,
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

const errorReason = (body: any, t: ReturnType<typeof useT>) => {
  switch (body?.code) {
    case 'no_matching_channels':
      return t(
        'ideas_approve_no_channels',
        "No connected channel matches this idea's target platforms. Connect one or choose channels."
      );
    case 'invalid_channel':
      return t('ideas_invalid_channel', 'A chosen channel is not available');
    case 'invalid_status':
      return t('ideas_invalid_status', 'This idea can no longer be approved');
    default:
      return body?.code || body?.message || t('ideas_unknown', 'Unknown error');
  }
};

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
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ id: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data, error, isLoading, mutate } = useIdeas({
    customer: customer || undefined,
    platform: platform || undefined,
    sort,
  });
  const { data: customers } = useIdeaCustomers();
  const reload = useCallback(() => {
    mutate();
  }, [mutate]);
  const openDraft = useOpenDraft(reload);

  useEffect(() => {
    return () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    };
  }, []);

  const grouped = useMemo(
    () => groupByStatus(data?.ideas || [], hideExpired),
    [data, hideExpired]
  );
  const newCount = grouped.NEW.length;

  const patch = useCallback(
    async (idea: IdeaItem, body: Record<string, string>) => {
      setBusy(idea.id);
      try {
        const res = await fetch(`/ideas/${idea.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          toaster.show(t('ideas_load_error', 'Could not load ideas. Try again.'), 'warning');
        }
        return res.ok;
      } finally {
        setBusy(null);
        reload();
      }
    },
    [fetch, reload, toaster, t]
  );

  const onApprove = useCallback(
    async (idea: IdeaItem, force = false) => {
      setBusy(idea.id);
      try {
        const res = await fetch(`/ideas/${idea.id}/approve`, {
          method: 'POST',
          body: JSON.stringify(force ? { force: true } : {}),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          toaster.show(
            t(
              'ideas_approve_done',
              'Draft created. Nothing is published until you schedule it.'
            ),
            'success'
          );
          reload();
          if (body.group) {
            await openDraft(body.group);
          }
          return;
        }
        if (body?.code === 'idea_expired') {
          const date = idea.expiresAt
            ? new Date(idea.expiresAt).toLocaleDateString(undefined, {
                day: 'numeric',
                month: 'short',
              })
            : '';
          setBusy(null);
          if (
            await deleteDialog(
              t('ideas_approve_expired', 'This idea expired on {{date}}. Approve anyway?', { date }),
              t('ideas_approve', 'Approve and make draft')
            )
          ) {
            await onApprove(idea, true);
          }
          return;
        }
        toaster.show(
          t('ideas_approve_error', 'Could not create the draft: {{reason}}', {
            reason: errorReason(body, t),
          }),
          'warning'
        );
      } finally {
        setBusy(null);
      }
    },
    [fetch, reload, openDraft, toaster, t]
  );

  const onMore = useCallback(
    async (idea: IdeaItem) => {
      setBusy(idea.id);
      try {
        await fetch(`/ideas/${idea.id}/feedback`, {
          method: 'POST',
          body: JSON.stringify({ kind: 'more' }),
        });
      } finally {
        setBusy(null);
        reload();
      }
    },
    [fetch, reload]
  );

  const onDrop = useCallback(
    async (idea: IdeaItem, reason: string) => {
      if (await patch(idea, { status: 'dropped', reason })) {
        setUndo({ id: idea.id });
        if (undoTimer.current) clearTimeout(undoTimer.current);
        undoTimer.current = setTimeout(() => setUndo(null), 10000);
      }
    },
    [patch]
  );

  const onUndo = useCallback(async () => {
    if (!undo) return;
    await patch({ id: undo.id } as IdeaItem, { status: 'new' });
    setUndo(null);
  }, [undo, patch]);

  const onMarkMade = useCallback(
    (idea: IdeaItem) => {
      patch(idea, { status: 'made' });
    },
    [patch]
  );

  const onOpenDraft = useCallback(
    (idea: IdeaItem) => {
      if (idea.draftGroup) openDraft(idea.draftGroup);
    },
    [openDraft]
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
            onApprove={(i) => {
              modals.closeAll();
              onApprove(i);
            }}
            onDrop={(i, reason) => {
              modals.closeAll();
              onDrop(i, reason);
            }}
          />
        ),
      });
    },
    [modals, t, onApprove, onDrop]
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

  if (isLoading) {
    return <LoadingComponent />;
  }

  if (error) {
    return (
      <div className="flex flex-col gap-[12px] items-start">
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
  if (noIdeasAtAll) {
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
          />
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-[16px] flex-1">
      <div className="flex flex-wrap items-center gap-[12px] text-[13px]">
        {(customers?.length || 0) > 1 && (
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
        <label className="flex items-center gap-[6px]">
          <input
            type="checkbox"
            checked={hideExpired}
            onChange={(e) => setHideExpired(e.target.checked)}
          />
          {t('ideas_hide_expired', 'Hide expired')}
        </label>
        <div className="ms-auto text-textItemBlur">
          {t('ideas_count_new', '{{count}} new', { count: newCount })}
        </div>
      </div>

      {undo && (
        <div className="flex items-center gap-[12px] p-[8px] rounded-[8px] border border-newTableBorder text-[13px]">
          <span>{t('ideas_dropped_note', 'Idea dropped.')}</span>
          <button type="button" className="underline" onClick={onUndo}>
            {t('ideas_undo', 'Undo')}
          </button>
        </div>
      )}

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
    </div>
  );
};
