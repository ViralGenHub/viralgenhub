'use client';

import { FC, useCallback, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Button } from '@gitroom/react/form/button';

const REPEAT_DAYS = 30;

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
      <Button secondary loading={busy} onClick={run('plug_reply')}>
        {t('results_followup_plug', 'Draft a plug reply')}
      </Button>
      <Button secondary loading={busy} onClick={run('cross_post')}>
        {t('results_followup_cross', 'Draft cross-posts')}
      </Button>
      <Button secondary loading={busy} onClick={run('sequel_idea')}>
        {t('results_followup_sequel', 'Add a Part 2 idea')}
      </Button>
      <Button secondary loading={busy} onClick={run('repeat', REPEAT_DAYS)}>
        {t('results_followup_repeat', 'Draft a repeat in {{days}} days', {
          days: REPEAT_DAYS,
        })}
      </Button>
    </div>
  );
};
