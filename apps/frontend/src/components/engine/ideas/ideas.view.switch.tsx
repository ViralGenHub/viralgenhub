'use client';

import React, { FC, useEffect, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { IdeasBoard } from '@gitroom/frontend/components/engine/ideas/ideas.board';
import { HooksLibrary } from '@gitroom/frontend/components/engine/hooks/hooks.library';

const KEY = 'vgh_ideas_view';
type View = 'board' | 'hooks';

// Tiny view switch for the Ideas page. Another view can be added to VIEWS.
export const IdeasViews: FC = () => {
  const t = useT();
  const user = useUser();
  const [view, setView] = useState<View>('board');

  useEffect(() => {
    try {
      const v = window.localStorage.getItem(KEY);
      if (v === 'board' || v === 'hooks') setView(v);
    } catch {
      // storage blocked: stay on the board
    }
  }, []);

  const pick = (v: View) => {
    setView(v);
    try {
      window.localStorage.setItem(KEY, v);
    } catch {
      // ignore
    }
  };

  // not allowed (off or locked): the board shows the same locked/off message
  if (!(user as any)?.engineUi?.ideas) {
    return <IdeasBoard />;
  }

  const VIEWS: [View, string, string][] = [
    ['board', 'ideas_view_board', 'Board'],
    ['hooks', 'ideas_view_hooks', 'Hooks'],
  ];

  return (
    <div className="flex flex-col gap-[12px] flex-1">
      <div className="flex gap-[4px]" role="tablist">
        {VIEWS.map(([v, key, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => pick(v)}
            className={clsx(
              'h-[32px] px-[14px] rounded-[8px] text-[13px] border',
              view === v
                ? 'border-btnPrimary text-btnPrimary font-[600]'
                : 'border-newTableBorder text-textItemBlur'
            )}
          >
            {t(key, label)}
          </button>
        ))}
      </div>
      {view === 'hooks' ? <HooksLibrary /> : <IdeasBoard />}
    </div>
  );
};
