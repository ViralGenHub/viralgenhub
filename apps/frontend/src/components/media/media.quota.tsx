'use client';

import React, { FC, useCallback, useEffect, useState } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CLEANUP_ACK_LABEL,
  CLEANUP_CONFIRM_WARNING,
  CLEANUP_PRESET_LABELS,
  RETENTION_NOTICE_LINES,
  RETENTION_NOTICE_TITLE,
  retentionLibraryNote,
  cleanupBlockedMessage,
  cleanupDoneMessage,
  cleanupPreviewMessage,
  quotaFullMessage,
  quotaWarnMessage,
} from '@gitroom/nestjs-libraries/media-retention/media.copy';
import {
  formatBytes,
  MediaUsage,
} from '@gitroom/nestjs-libraries/media-retention/media.retention.config';

type Preset = keyof typeof CLEANUP_PRESET_LABELS;

// Per-browser conveniences only; every read and write is guarded because
// storage can be blocked. The server never relies on them.
const CLEANUP_ACK_KEY = 'vgh_cleanup_ack_v1';
const RETENTION_NOTICE_KEY = 'vgh_retention_notice_v1';
const readFlag = (key: string) => {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch (err) {
    return false;
  }
};
const writeFlag = (key: string) => {
  try {
    window.localStorage.setItem(key, '1');
  } catch (err) {
    // ignore
  }
};

export const useMediaUsage = () => {
  const fetch = useFetch();
  return useSWR<MediaUsage>(
    'media-usage',
    async () => (await fetch('/media/usage')).json(),
    { revalidateOnFocus: false }
  );
};

// What the library says about space: nothing under 80%, a warning from 80%, a
// red one from 95% and when full. The server enforces the limit; this only
// explains it.
export const QuotaBanner: FC<{
  usage?: MediaUsage;
  onCleanUp: () => void;
}> = ({ usage, onCleanUp }) => {
  const t = useT();
  if (!usage) {
    return null;
  }
  const text =
    usage.level === 'full'
      ? quotaFullMessage(usage.usedBytes, usage.quotaBytes)
      : usage.level === 'ok'
      ? ''
      : quotaWarnMessage(usage.usedBytes, usage.quotaBytes);
  return (
    <div
      className="flex flex-col gap-[6px] mb-[8px]"
      data-testid="media-quota"
    >
      <div className="flex items-center gap-[10px] text-[13px] text-newTextColor/[0.6]">
        <div className="flex-1 h-[6px] rounded-full bg-newBgColorInner overflow-hidden max-w-[240px]">
          <div
            className={clsx(
              'h-full',
              usage.level === 'ok' && 'bg-[#612BD3]',
              usage.level === 'warn' && 'bg-[#E7A100]',
              (usage.level === 'critical' || usage.level === 'full') &&
                'bg-[#FF3F3F]'
            )}
            style={{ width: `${usage.percent}%` }}
          />
        </div>
        <span>
          {formatBytes(usage.usedBytes)} {t('vgh_quota_of', 'of')}{' '}
          {formatBytes(usage.quotaBytes)} {t('vgh_quota_used', 'used')}
        </span>
      </div>
      <div
        className="text-[12px] text-newTextColor/[0.6]"
        data-testid="media-retention-note"
      >
        {retentionLibraryNote}
      </div>
      {!!text && (
        <div
          role="alert"
          className={clsx(
            'flex items-center gap-[12px] rounded-[8px] px-[12px] py-[8px] text-[14px] border',
            usage.level === 'warn'
              ? 'border-[#E7A100] bg-[#E7A100]/10'
              : 'border-[#FF3F3F] bg-[#FF3F3F]/10'
          )}
        >
          <span className="flex-1">{text}</span>
          <button
            onClick={onCleanUp}
            className="cursor-pointer underline font-[600] whitespace-nowrap"
          >
            {t('vgh_clean_up', 'Clean up')}
          </button>
        </div>
      )}
    </div>
  );
};

interface Preview {
  count: number;
  bytes: number;
  blockedScheduled: number;
  blockedOther: number;
  remaining: number;
}

// Clean up: pick a preset (or arrive with the ticked ids), see how many files
// and how much space it frees, confirm. Deleting is real: the files leave
// storage. Files a scheduled, queued or draft post uses are never included.
export const CleanupDialog: FC<{
  ids?: string[];
  close: () => void;
  onDone: () => void;
}> = ({ ids, close, onDone }) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const t = useT();
  const [preset, setPreset] = useState<Preset>('published_older_7d');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [step, setStep] = useState<'choose' | 'confirm'>(
    ids?.length ? 'confirm' : 'choose'
  );
  const [busy, setBusy] = useState(false);
  // The first Clean up on this browser needs an explicit tick; later ones show
  // the same warning without it.
  const [acked, setAcked] = useState<boolean>(() => readFlag(CLEANUP_ACK_KEY));
  const [ticked, setTicked] = useState(false);

  const body = useCallback(
    (confirm?: boolean) =>
      JSON.stringify(
        ids?.length
          ? { ids, ...(confirm ? { confirm: true } : {}) }
          : { preset, ...(confirm ? { confirm: true } : {}) }
      ),
    [ids, preset]
  );

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    (async () => {
      const res = await fetch('/media/cleanup/preview', {
        method: 'POST',
        body: body(),
      });
      if (!cancelled && res.ok) {
        setPreview(await res.json());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [body]);

  const run = useCallback(async () => {
    if (!acked && !ticked) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/media/cleanup', {
        method: 'POST',
        body: body(true),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        toaster.show(result?.message?.toString?.() || 'Clean up failed', 'warning');
        return;
      }
      toaster.show(
        cleanupDoneMessage(result.deleted, formatBytes(result.bytes)) +
          (result.remaining ? ` ${result.remaining} more match: run Clean up again.` : ''),
        'success'
      );
      writeFlag(CLEANUP_ACK_KEY);
      onDone();
      close();
    } finally {
      setBusy(false);
    }
  }, [body, onDone, close, acked, ticked]);

  const blocked = preview
    ? cleanupBlockedMessage(preview.blockedScheduled, preview.blockedOther)
    : '';

  return (
    <div className="flex flex-col gap-[16px] p-[8px] max-w-[560px]">
      {step === 'choose' && !ids?.length && (
        <div className="flex flex-col gap-[10px]">
          {(Object.keys(CLEANUP_PRESET_LABELS) as Preset[]).map((key) => (
            <label
              key={key}
              className={clsx(
                'flex gap-[10px] items-start cursor-pointer rounded-[8px] border p-[12px]',
                preset === key ? 'border-[#612BD3]' : 'border-newColColor'
              )}
            >
              <input
                type="radio"
                name="cleanup-preset"
                checked={preset === key}
                onChange={() => setPreset(key)}
              />
              <span>
                <div className="font-[600]">
                  {t(`vgh_cleanup_${key}`, CLEANUP_PRESET_LABELS[key].label)}
                </div>
                <div className="text-[13px] text-newTextColor/[0.6]">
                  {CLEANUP_PRESET_LABELS[key].help}
                </div>
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="min-h-[44px] text-[14px]" data-testid="cleanup-preview">
        {!preview
          ? t('vgh_cleanup_counting', 'Counting...')
          : cleanupPreviewMessage(preview.count, formatBytes(preview.bytes))}
        {!!blocked && <div className="mt-[6px] text-[#E7A100]">{blocked}</div>}
      </div>
      {step === 'confirm' && (
        <div
          role="alert"
          className="flex flex-col gap-[8px] rounded-[8px] border border-[#FF3F3F] bg-[#FF3F3F]/10 p-[12px] text-[14px]"
          data-testid="cleanup-warning"
        >
          <div>{CLEANUP_CONFIRM_WARNING}</div>
          {!acked && (
            <label className="flex gap-[8px] items-start cursor-pointer">
              <input
                type="checkbox"
                checked={ticked}
                onChange={(e) => setTicked(e.target.checked)}
              />
              <span>{CLEANUP_ACK_LABEL}</span>
            </label>
          )}
        </div>
      )}
      <div className="flex justify-end gap-[8px]">
        <button
          onClick={close}
          className="cursor-pointer h-[44px] px-[16px] border border-newTextColor/10 rounded-[8px]"
        >
          {t('cancel', 'Cancel')}
        </button>
        {step === 'choose' ? (
          <button
            disabled={!preview || !preview.count}
            onClick={() => setStep('confirm')}
            className="cursor-pointer h-[44px] px-[16px] rounded-[8px] bg-[#612BD3] text-white disabled:opacity-50"
          >
            {t('vgh_cleanup_review', 'Review')}
          </button>
        ) : (
          <button
            disabled={
              !preview || !preview.count || busy || (!acked && !ticked)
            }
            onClick={run}
            className="cursor-pointer h-[44px] px-[16px] rounded-[8px] bg-[#FF3F3F] text-white disabled:opacity-50"
          >
            {busy
              ? t('vgh_cleanup_deleting', 'Deleting...')
              : `${t('vgh_cleanup_confirm', 'Yes, delete')} ${
                  preview?.count ?? 0
                } ${preview?.count === 1 ? 'file' : 'files'}`}
          </button>
        )}
      </div>
    </div>
  );
};

export const useCleanupDialog = (onDone: () => void) => {
  const modals = useModals();
  const t = useT();
  return useCallback(
    (ids?: string[]) =>
      modals.openModal({
        title: ids?.length
          ? t('vgh_cleanup_selected_title', 'Delete selected media')
          : t('vgh_cleanup_title', 'Clean up your media library'),
        askClose: false,
        closeOnEscape: true,
        children: (close: () => void) => (
          <CleanupDialog ids={ids} close={close} onDone={onDone} />
        ),
      }),
    [modals, onDone, t]
  );
};

// One-time notice when the 30-day expiry is switched on (the server reports
// retentionMode 'on'). Dismissed per browser; shown on every page of the app.
export const RetentionNotice: FC = () => {
  const { data } = useMediaUsage();
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    setDismissed(readFlag(RETENTION_NOTICE_KEY));
  }, []);
  if (dismissed || !data || data.retentionMode !== 'on') {
    return null;
  }
  return (
    <div
      role="alert"
      className="mx-[16px] my-[8px] flex gap-[12px] items-start rounded-[8px] border border-[#E7A100] bg-[#E7A100]/10 px-[12px] py-[10px] text-[14px]"
      data-testid="retention-notice"
    >
      <div className="flex-1 flex flex-col gap-[4px]">
        <div className="font-[600]">{RETENTION_NOTICE_TITLE}</div>
        {RETENTION_NOTICE_LINES.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <button
        onClick={() => {
          writeFlag(RETENTION_NOTICE_KEY);
          setDismissed(true);
        }}
        className="cursor-pointer underline font-[600] whitespace-nowrap"
      >
        Got it
      </button>
    </div>
  );
};
