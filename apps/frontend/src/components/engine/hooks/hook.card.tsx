'use client';

import React, { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  categoryLabel,
  HookItem,
  outlierText,
  safeHttpsUrl,
  splitFormula,
} from '@gitroom/frontend/components/engine/hooks/hooks.view';

export const HookCard: FC<{
  hook: HookItem;
  onCopy: (hook: HookItem) => void;
  onToggleSaved: (hook: HookItem) => void;
}> = ({ hook, onCopy, onToggleSaved }) => {
  const t = useT();
  const url = safeHttpsUrl(hook.exampleUrl);
  const thumb = safeHttpsUrl(hook.exampleThumbnailUrl);
  const x = outlierText(hook.bestOutlier);
  const hasExample = !!(url || thumb || hook.exampleChannel || x);

  const example = (
    <>
      {thumb && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumb}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-[56px] h-[32px] rounded-[4px] object-cover bg-newBgColorInner shrink-0"
        />
      )}
      <span className="min-w-0 truncate">
        {hook.exampleChannel || t('hooks_example', 'Example')}
      </span>
      {x && <span className="font-[600] text-textColor shrink-0">{x}</span>}
    </>
  );

  return (
    <div
      className="flex flex-col gap-[10px] p-[14px] rounded-[12px] border border-newTableBorder bg-newBgColor text-[13px]"
      data-testid="hook-card"
    >
      <div className="text-[16px] leading-[24px] font-[500]">
        {splitFormula(hook.formula).map((p, i) =>
          p.blank ? (
            <span
              key={i}
              className="mx-[1px] px-[6px] py-[1px] rounded-[6px] bg-newBgColorInner border border-newTableBorder text-textItemBlur text-[14px]"
            >
              {p.text}
            </span>
          ) : (
            <span key={i}>{p.text}</span>
          )
        )}
      </div>
      <div className="flex flex-wrap items-center gap-[8px] text-textItemBlur">
        <span className="px-[8px] py-[2px] rounded-full border border-newTableBorder">
          {categoryLabel(hook.category)}
        </span>
        <span>
          {hook.timesSeen === 1
            ? t('hooks_seen_once', 'Seen once')
            : t('hooks_seen_times', 'Seen {{n}} times', { n: hook.timesSeen })}
        </span>
      </div>
      {hook.whyItWorks && (
        <div className="text-textItemBlur truncate" title={hook.whyItWorks}>
          {hook.whyItWorks}
        </div>
      )}
      {hasExample && (
        <div className="flex items-center gap-[8px] text-textItemBlur min-w-0">
          <span className="shrink-0">{t('hooks_seen_on', 'Seen on')}</span>
          {url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-[8px] min-w-0 underline"
            >
              {example}
            </a>
          ) : (
            <span className="flex items-center gap-[8px] min-w-0">{example}</span>
          )}
        </div>
      )}
      <div className="flex items-center gap-[8px] mt-auto pt-[4px]">
        <button
          type="button"
          onClick={() => onCopy(hook)}
          className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder"
        >
          {t('hooks_copy', 'Copy')}
        </button>
        <button
          type="button"
          onClick={() => onToggleSaved(hook)}
          aria-pressed={hook.saved}
          aria-label={
            hook.saved ? t('hooks_unsave', 'Unsave') : t('hooks_save', 'Save')
          }
          className={clsx(
            'h-[32px] px-[12px] rounded-[8px] border border-newTableBorder flex items-center gap-[6px]',
            hook.saved && 'text-newTextColor border-btnPrimary bg-btnPrimary/20'
          )}
        >
          <span aria-hidden="true">{hook.saved ? '★' : '☆'}</span>
          {hook.saved ? t('hooks_saved', 'Saved') : t('hooks_save', 'Save')}
        </button>
      </div>
    </div>
  );
};
