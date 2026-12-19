'use client';

import { FC, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { parseComposeQuery } from '@gitroom/helpers/utils/mobile.app';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useCreatePostPrefilled } from '@gitroom/frontend/components/launches/new.post';

// Share into ViralGenHub from the native app: `/launches?compose=1&text=...&media=id1,id2`
// opens the new-post composer with the text and the pictures or video filled
// in, then removes the query from the address so a reload does not open it
// again. Only media of the current workspace is used: each id is looked up
// with the workspace-scoped status call, and an id that is not found is skipped.
// Must run inside CalendarWeekProvider.
export const ComposeFromShare: FC = () => {
  const params = useSearchParams();
  const fetch = useFetch();
  const t = useT();
  const toaster = useToaster();
  const { integrations } = useCalendar();
  const open = useCreatePostPrefilled();
  const done = useRef(false);

  useEffect(() => {
    // the channel list is loaded before this component renders: undefined means
    // not yet, an empty list means the workspace really has no channels
    if (done.current || !integrations) {
      return;
    }
    const query = parseComposeQuery(params);
    if (!query) {
      return;
    }
    done.current = true;
    // strip the query first, whatever happens next
    const url = new URL(window.location.href);
    ['compose', 'text', 'media'].forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(
      window.history.state,
      '',
      url.pathname + (url.search || '') + url.hash
    );
    // nothing to post to: show the normal empty state and say what to do
    if (!integrations.length) {
      toaster.show(
        t('mobile_compose_no_channel', 'Connect a channel first, then share again.'),
        'warning'
      );
      return;
    }

    (async () => {
      const found = await Promise.all(
        query.media.map(async (id) => {
          try {
            const res = await fetch(`/media/${encodeURIComponent(id)}/status`);
            if (!res.ok) {
              return null;
            }
            const m = await res.json();
            return m?.id && m?.path ? { id: m.id as string, path: m.path as string } : null;
          } catch {
            return null;
          }
        })
      );
      await open({
        text: query.text,
        media: found.filter(Boolean) as Array<{ id: string; path: string }>,
      });
    })();
  }, [params, integrations]);

  return null;
};
