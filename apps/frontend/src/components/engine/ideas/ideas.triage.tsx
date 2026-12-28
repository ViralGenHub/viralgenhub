'use client';

import React, { FC, useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useAnyModalOpen } from '@gitroom/frontend/components/layout/new-modal';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import {
  DROP_REASONS,
  ageText,
  IdeaItem,
  IdeaWorkspace,
  isCopy,
  nextSelectedId,
  outlierX,
  platformName,
  safeHttpsUrl,
  triageKeyIgnored,
} from '@gitroom/frontend/components/engine/ideas/idea.view';
import { IdeaDetail } from '@gitroom/frontend/components/engine/ideas/idea.detail.drawer';

const rowId = (id: string) => `triage-row-${id}`;

const Kbd: FC<{ children: string }> = ({ children }) => (
  <kbd className="ms-[6px] rounded-[4px] border border-current/30 px-[5px] text-[11px] leading-[16px] opacity-70">
    {children}
  </kbd>
);

const SHORTCUTS: [string, string, string][] = [
  ['J / K, ↓ / ↑', 'ideas_triage_key_move', 'Next or previous idea'],
  ['A', 'ideas_triage_key_approve', 'Approve and make draft'],
  ['D', 'ideas_triage_key_drop', 'Drop'],
  ['U', 'ideas_triage_key_undo', 'Undo drop'],
  ['O', 'ideas_triage_key_open', 'Open source in a new tab'],
  ['?', 'ideas_triage_key_help', 'Show or hide this list'],
  ['Esc', 'ideas_triage_key_close', 'Close this list'],
];

const sourceLink = (idea: IdeaItem) => {
  try {
    const u = new URL(idea.sourceUrl || '');
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch (err) {
    return null;
  }
};

const Row: FC<{
  idea: IdeaItem;
  selected: boolean;
  onPick: (idea: IdeaItem) => void;
}> = ({ idea, selected, onPick }) => {
  const t = useT();
  const thumb = safeHttpsUrl(idea.sourceThumbnailUrl);
  const x = outlierX(idea.sourceOutlier);
  const age = ageText(idea.provenance?.generated_at);
  const click = useCallback(() => onPick(idea), [onPick, idea]);
  return (
    <div
      id={rowId(idea.id)}
      role="option"
      aria-selected={selected}
      onClick={click}
      className={clsx(
        'flex gap-[10px] p-[8px] rounded-[10px] border cursor-pointer text-[13px]',
        selected
          ? 'border-btnPrimary bg-boxHover ring-1 ring-btnPrimary'
          : 'border-newTableBorder bg-newBgColor hover:bg-boxHover'
      )}
    >
      <div className="w-[72px] h-[54px] min-w-[72px] rounded-[8px] overflow-hidden bg-black/20 flex items-center justify-center">
        {thumb ? (
          <img
            src={thumb}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          !isCopy(idea) && (
            <PlatformIcon identifier={idea.sourcePlatform} size={24} alt="" />
          )
        )}
      </div>
      <div className="flex flex-col gap-[2px] min-w-0 flex-1">
        <div className="font-[600] text-[14px] truncate">{idea.topic}</div>
        {!!idea.claim && (
          <div className="text-textItemBlur truncate">{idea.claim}</div>
        )}
        <div className="text-textItemBlur flex flex-wrap gap-x-[8px]">
          {x !== null && <span className="font-[600] text-textColor">{x}x</span>}
          {!!idea.workspaceName && <span>{idea.workspaceName}</span>}
          {!isCopy(idea) && <span>{platformName(idea.sourcePlatform)}</span>}
          {!!age && (
            <span>{t('ideas_triage_age', '{{age}} ago', { age })}</span>
          )}
        </div>
      </div>
    </div>
  );
};

// Triage view: New ideas best score first on the left, the picked idea in full
// on the right, everything on the keyboard. Phones get the list only; a tap
// opens the same detail sheet the Board uses.
export const IdeasTriage: FC<{
  ideas: IdeaItem[];
  busy: string | null;
  canUndo: boolean;
  onApprove: (idea: IdeaItem) => Promise<boolean> | void;
  onDrop: (idea: IdeaItem, reason: string) => Promise<boolean> | void;
  onUndo: () => Promise<string | null> | void;
  onOpenSheet: (idea: IdeaItem) => void;
  onBoard: () => void;
  sendTargets?: (idea: IdeaItem) => IdeaWorkspace[];
  onSend?: (idea: IdeaItem, target: IdeaWorkspace) => void;
}> = ({
  ideas,
  busy,
  canUndo,
  onApprove,
  onDrop,
  onUndo,
  onOpenSheet,
  onBoard,
  sendTargets,
  onSend,
}) => {
  const t = useT();
  const modalOpen = useAnyModalOpen();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [reason, setReason] = useState('');
  const lastIndex = useRef(0);

  const ids = ideas.map((i) => i.id);
  const currentId = nextSelectedId(ids, selectedId, lastIndex.current);
  const current = ideas.find((i) => i.id === currentId) || null;
  if (currentId) {
    lastIndex.current = ids.indexOf(currentId);
  }
  useEffect(() => {
    if (currentId !== selectedId) {
      setSelectedId(currentId);
    }
  }, [currentId, selectedId]);

  useEffect(() => {
    if (currentId) {
      document
        .getElementById(rowId(currentId))
        ?.scrollIntoView({ block: 'nearest' });
    }
  }, [currentId]);

  const pick = useCallback(
    (idea: IdeaItem) => {
      if (window.matchMedia('(max-width: 1025px)').matches) {
        onOpenSheet(idea);
        return;
      }
      setSelectedId(idea.id);
    },
    [onOpenSheet]
  );

  const move = useCallback(
    (delta: number) => {
      if (!ids.length) return;
      const at = Math.min(Math.max(ids.indexOf(currentId || '') + delta, 0), ids.length - 1);
      setSelectedId(ids[at]);
    },
    [ids.join('|'), currentId]
  );

  const approve = useCallback(() => {
    if (current && !busy) onApprove(current);
  }, [current, busy, onApprove]);

  const drop = useCallback(() => {
    if (current && !busy) onDrop(current, reason);
  }, [current, busy, onDrop, reason]);

  const undo = useCallback(async () => {
    if (!canUndo) return;
    const id = await onUndo();
    if (id) setSelectedId(id);
  }, [canUndo, onUndo]);

  const openSource = useCallback(() => {
    const url = current ? sourceLink(current) : null;
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }, [current]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        triageKeyIgnored({
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          targetTag: el?.tagName,
          targetEditable: !!el?.isContentEditable,
          dialogOpen: modalOpen,
        })
      ) {
        return;
      }
      if (e.key === 'Escape') {
        if (help) {
          e.preventDefault();
          setHelp(false);
        }
        return;
      }
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const handlers: Record<string, () => void> = {
        ArrowDown: () => move(1),
        j: () => move(1),
        ArrowUp: () => move(-1),
        k: () => move(-1),
        a: approve,
        d: drop,
        u: undo,
        o: openSource,
        '?': () => setHelp((v) => !v),
      };
      const run = handlers[k];
      if (run) {
        e.preventDefault();
        run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, help, move, approve, drop, undo, openSource]);

  if (!ideas.length) {
    return (
      <div className="flex flex-col gap-[12px] items-start text-[14px]">
        <div>
          {t(
            'ideas_triage_empty',
            "Nothing to triage. New ideas arrive after the engine's daily run."
          )}
        </div>
        {canUndo && (
          <button type="button" className="underline" onClick={undo}>
            {t('ideas_undo', 'Undo')}
          </button>
        )}
        <button
          type="button"
          onClick={onBoard}
          className="h-[36px] px-[16px] rounded-[8px] border border-newTableBorder"
        >
          {t('ideas_triage_back_board', 'Back to Board')}
        </button>
      </div>
    );
  }

  const link = current ? sourceLink(current) : null;
  const btn = 'h-[36px] px-[14px] rounded-[8px] inline-flex items-center disabled:opacity-50';

  return (
    <div className="flex flex-col gap-[8px] flex-1 min-h-0">
      <div className="flex items-center gap-[12px] text-[13px] text-textItemBlur">
        <span data-testid="triage-count">
          {t('ideas_triage_count', '{{count}} to triage', { count: ideas.length })}
        </span>
        <button
          type="button"
          onClick={() => setHelp((v) => !v)}
          className="ms-auto underline mobile:hidden"
        >
          {t('ideas_triage_shortcuts', 'Keyboard shortcuts')}
          <Kbd>?</Kbd>
        </button>
      </div>

      {help && (
        <div
          role="dialog"
          aria-label={t('ideas_triage_shortcuts', 'Keyboard shortcuts')}
          className="rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px] text-[13px] flex flex-col gap-[4px] max-w-[420px]"
        >
          <div className="font-[600]">
            {t('ideas_triage_shortcuts', 'Keyboard shortcuts')}
          </div>
          {SHORTCUTS.map(([keys, key, label]) => (
            <div key={keys} className="flex gap-[12px]">
              <kbd className="min-w-[90px] text-textItemBlur">{keys}</kbd>
              <span>{t(key, label)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-[minmax(320px,2fr)_3fr] gap-[12px] flex-1 min-h-0 mobile:block">
        <div
          role="listbox"
          tabIndex={0}
          aria-label={t('ideas_triage_list', 'Ideas to triage')}
          aria-activedescendant={currentId ? rowId(currentId) : undefined}
          className="flex flex-col gap-[6px] overflow-y-auto max-h-[calc(100vh-230px)] mobile:max-h-none rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary p-[2px]"
        >
          {ideas.map((idea) => (
            <Row
              key={idea.id}
              idea={idea}
              selected={idea.id === currentId}
              onPick={pick}
            />
          ))}
        </div>

        {current && (
          <div className="mobile:hidden flex flex-col gap-[12px] overflow-y-auto max-h-[calc(100vh-230px)] rounded-[12px] border border-newTableBorder p-[16px]">
            <div className="text-[18px] font-[600]">{current.topic}</div>
            <div className="flex flex-wrap items-center gap-[8px]">
              <button
                type="button"
                disabled={!!busy}
                onClick={approve}
                className={clsx(btn, 'bg-btnPrimary text-white font-[600]')}
              >
                {t('ideas_approve', 'Approve and make draft')}
                <Kbd>A</Kbd>
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={drop}
                className={clsx(btn, 'border border-newTableBorder')}
              >
                {t('ideas_drop', 'Drop')}
                <Kbd>D</Kbd>
              </button>
              <select
                aria-label={t('ideas_triage_drop_reason', 'Reason for dropping (optional)')}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  e.target.blur();
                }}
                className="h-[36px] px-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor text-[13px]"
              >
                <option value="">
                  {t('ideas_triage_no_reason', 'No reason')}
                </option>
                {DROP_REASONS.map(([value, key, label]) => (
                  <option key={value} value={value}>
                    {t(key, label)}
                  </option>
                ))}
              </select>
              {canUndo && (
                <button
                  type="button"
                  onClick={undo}
                  className={clsx(btn, 'border border-newTableBorder')}
                >
                  {t('ideas_triage_undo_drop', 'Undo drop')}
                  <Kbd>U</Kbd>
                </button>
              )}
              {!!link && (
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={clsx(btn, 'border border-newTableBorder')}
                >
                  {t('ideas_triage_open_source', 'Open source')}
                  <Kbd>O</Kbd>
                </a>
              )}
            </div>
            <IdeaDetail
              key={current.id}
              idea={current}
              hideActions
              sendTargets={sendTargets?.(current)}
              onSend={onSend}
            />
          </div>
        )}
      </div>
    </div>
  );
};
