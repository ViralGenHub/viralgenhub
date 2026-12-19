'use client';

import React, { FC, useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AnalysisTab,
  analysisTabs,
  IdeaItem,
  ideaMarkdown,
  sectionTime,
} from '@gitroom/frontend/components/engine/ideas/idea.view';

// One click copies the whole idea as clean markdown for any assistant.
export const CopyForAi: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) {
      return;
    }
    const id = setTimeout(() => setDone(false), 1800);
    return () => clearTimeout(id);
  }, [done]);
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(ideaMarkdown(idea));
      setDone(true);
    } catch {
      // clipboard blocked: nothing to do, the button stays as it was
    }
  }, [idea]);
  return (
    <button
      type="button"
      onClick={copy}
      data-testid="idea-copy-ai"
      className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder text-[13px]"
    >
      {done
        ? t('ideas_copied', 'Copied')
        : t('ideas_copy_for_ai', 'Copy for AI')}
    </button>
  );
};

const TAB_LABEL: Record<AnalysisTab, [string, string]> = {
  idea: ['ideas_an_idea', 'Idea'],
  hook: ['ideas_an_hook', 'Hook'],
  structure: ['ideas_an_structure', 'Structure'],
  look: ['ideas_an_look', 'Look'],
};

export const AnalysisPanel: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  const a = idea.analysis;
  const tabs = analysisTabs(a);
  const [tab, setTab] = useState<AnalysisTab | null>(null);
  if (!a || !tabs.length) {
    return null;
  }
  const current = tab && tabs.includes(tab) ? tab : tabs[0];
  return (
    <div className="flex flex-col gap-[8px]" data-testid="idea-analysis">
      <div className="font-[600]">{t('ideas_analysis', 'Why it worked')}</div>
      <div role="tablist" className="flex gap-[6px] flex-wrap">
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={k === current}
            onClick={() => setTab(k)}
            className={clsx(
              'h-[28px] px-[10px] rounded-full border text-[12px]',
              k === current
                ? 'border-btnPrimary bg-btnPrimary/20 text-newTextColor'
                : 'border-newTableBorder'
            )}
          >
            {t(TAB_LABEL[k][0], TAB_LABEL[k][1])}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="flex flex-col gap-[6px]">
        {current === 'idea' && (
          <>
            {!!a.belief && (
              <div>
                <span className="text-textItemBlur">
                  {t('ideas_an_belief', 'Viewers assume')}:{' '}
                </span>
                {a.belief}
              </div>
            )}
            {!!a.reality && (
              <div>
                <span className="text-textItemBlur">
                  {t('ideas_an_reality', 'The video shows')}:{' '}
                </span>
                {a.reality}
              </div>
            )}
            {!!a.why_it_works && <div>{a.why_it_works}</div>}
          </>
        )}
        {current === 'hook' && !!a.hook_formula && (
          <div className="italic">{a.hook_formula}</div>
        )}
        {current === 'structure' && (
          <ol className="flex flex-col gap-[4px]">
            {(a.sections || []).map((s, i) => (
              <li key={i} className="flex gap-[8px]">
                <span className="w-[64px] shrink-0 text-textItemBlur">
                  {sectionTime(s)}
                </span>
                <span>
                  <span className="font-[600]">{s.name}</span>
                  {!!s.purpose && <span>: {s.purpose}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
        {current === 'look' && !!a.visual_hook && <div>{a.visual_hook}</div>}
      </div>
    </div>
  );
};
