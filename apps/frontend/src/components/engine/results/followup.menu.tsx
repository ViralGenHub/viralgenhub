'use client';

import { FC, useCallback, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

const REPEAT_DAYS = 30;
const btn =
  'h-[32px] px-[12px] rounded-[8px] border border-newTableBorder text-[13px] disabled:opacity-50';

// Every button creates DRAFTS on the server; nothing here publishes.
export const FollowupMenu: FC<{ postId: string }> = ({ postId }) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const t = useT();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    (kind: string, days?: number) => async () => {
      setBusy(true);
      try {
        const response = await fetch(`/results/${postId}/followups`, {
          method: 'POST',
          body: JSON.stringify({ kind, days }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error('failed');
        }
        toaster.show(
          data.alreadyCreated
            ? t('results_followup_exists', 'Already created')
            : t(
                'results_followup_done',
                'Created as drafts. Nothing is published.'
              ),
          'success'
        );
      } catch (e) {
        toaster.show(t('results_error', 'Could not load results. Try again.'), 'warning');
      } finally {
        setBusy(false);
      }
    },
    [postId, t]
  );

  return (
    <div className="flex flex-wrap items-center gap-[8px]">
      <span className="text-[12px] text-textColor/70">
        {t('results_followup', 'Follow up')}
      </span>
      <button type="button" disabled={busy} onClick={run('plug_reply')} className={btn}>
        {t('results_followup_plug', 'Draft a plug reply')}
      </button>
      <button type="button" disabled={busy} onClick={run('cross_post')} className={btn}>
        {t('results_followup_cross', 'Draft cross-posts')}
      </button>
      <button type="button" disabled={busy} onClick={run('sequel_idea')} className={btn}>
        {t('results_followup_sequel', 'Add a Part 2 idea')}
      </button>
      <button type="button" disabled={busy} onClick={run('repeat', REPEAT_DAYS)} className={btn}>
        {t('results_followup_repeat', 'Draft a repeat in {{days}} days', {
          days: REPEAT_DAYS,
        })}
      </button>
    </div>
  );
};
