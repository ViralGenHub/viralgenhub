'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { IdeaItem } from '@gitroom/frontend/components/engine/ideas/idea.view';
import { useOpenDraft } from '@gitroom/frontend/components/engine/ideas/use.open.draft';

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

// The idea actions shared by the Board and the Triage view: approve (with the
// "expired, approve anyway?" confirm and the no-channels error), drop with an
// undo window, "more like this", mark made, open the draft.
export const useIdeaActions = (reload: () => void) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const openDraft = useOpenDraft(reload);
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ id: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    };
  }, []);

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

  // Resolves true when the draft was made (so a caller can move on).
  const onApprove = useCallback(
    async (idea: IdeaItem, force = false): Promise<boolean> => {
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
          return true;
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
            return await onApprove(idea, true);
          }
          return false;
        }
        toaster.show(
          t('ideas_approve_error', 'Could not create the draft: {{reason}}', {
            reason: errorReason(body, t),
          }),
          'warning'
        );
        return false;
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
      const ok = await patch(idea, { status: 'dropped', reason });
      if (ok) {
        setUndo({ id: idea.id });
        if (undoTimer.current) clearTimeout(undoTimer.current);
        undoTimer.current = setTimeout(() => setUndo(null), 10000);
      }
      return ok;
    },
    [patch]
  );

  const onUndo = useCallback(async () => {
    if (!undo) return null;
    const id = undo.id;
    await patch({ id } as IdeaItem, { status: 'new' });
    setUndo(null);
    return id;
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

  return {
    busy,
    undo,
    onApprove,
    onMore,
    onDrop,
    onUndo,
    onMarkMade,
    onOpenDraft,
  };
};
