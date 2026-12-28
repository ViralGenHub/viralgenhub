'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import {
  ideaPath,
  IdeaItem,
  IdeaWorkspace,
  isElsewhere,
  platformList,
  SisterWarning,
} from '@gitroom/frontend/components/engine/ideas/idea.view';
import { useOpenDraft } from '@gitroom/frontend/components/engine/ideas/use.open.draft';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

const errorReason = (body: any, t: ReturnType<typeof useT>) => {
  switch (body?.code) {
    case 'no_matching_channels':
      return t(
        'ideas_approve_no_channels',
        "No connected channel matches this idea's target platforms. Connect one or choose channels."
      );
    case 'invalid_channel':
      return t('ideas_invalid_channel', 'A chosen channel is not available');
    case 'approve_in_progress':
      return t(
        'ideas_approve_in_progress',
        'This idea is already being approved. Wait a moment.'
      );
    case 'invalid_status':
      return t('ideas_invalid_status', 'This idea can no longer be approved');
    case 'workspace_not_found':
      return t(
        'ideas_ws_no_access',
        'You no longer have access to Ideas in that workspace'
      );
    case 'plan_post_limit':
      return t(
        'ideas_ws_post_limit',
        'That workspace has used all the posts in its plan this month'
      );
    case 'nothing_to_send':
      return t(
        'ideas_ws_nothing_to_send',
        "This idea only repeats the source's title, so there is nothing of ours to copy"
      );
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
  const orgId = useUser()?.orgId;
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{
    id: string;
    workspaceId?: string;
  } | null>(null);
  const [made, setMade] = useState<{
    text: string;
    group: string;
    // set when the draft is in a workspace other than the one on screen
    elsewhere?: { id: string; name: string };
  } | null>(null);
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
        const res = await fetch(ideaPath(idea, orgId), {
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
    [fetch, reload, toaster, t, orgId]
  );

  const warningText = useCallback(
    (w: SisterWarning) =>
      t(
        'ideas_ws_similar',
        'Similar topic in {{workspace}} in the last 14 days: {{topic}}',
        { workspace: w.workspaceName, topic: w.topic }
      ),
    [t]
  );

  // the draft can only be opened from its own workspace
  const switchTo = useCallback(
    async (workspace: { id: string; name: string }) => {
      if (
        await deleteDialog(
          t(
            'ideas_ws_switch_text',
            'This draft is in {{workspace}}. Switch to that workspace, then press Open draft there.',
            { workspace: workspace.name }
          ),
          t('ideas_ws_switch', 'Switch workspace'),
          t('ideas_ws_switch_title', 'Open the draft')
        )
      ) {
        await fetch('/user/change-org', {
          method: 'POST',
          body: JSON.stringify({ id: workspace.id }),
        });
        window.location.reload();
      }
    },
    [fetch, t]
  );

  const onSend = useCallback(
    async (idea: IdeaItem, target: IdeaWorkspace) => {
      setBusy(idea.id);
      try {
        const res = await fetch(
          `/idea-workspaces/${idea.workspaceId || orgId}/ideas/${idea.id}/send`,
          {
            method: 'POST',
            body: JSON.stringify({ targetWorkspaceId: target.id }),
          }
        );
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          toaster.show(
            t('ideas_ws_send_error', 'Could not send the idea: {{reason}}', {
              reason: errorReason(body, t),
            }),
            'warning'
          );
          return;
        }
        toaster.show(
          body.existing
            ? t('ideas_ws_already', '{{workspace}} already has this idea.', {
                workspace: target.name,
              })
            : t('ideas_ws_sent', 'Idea copied to {{workspace}}.', {
                workspace: target.name,
              }),
          'success'
        );
      } finally {
        setBusy(null);
        reload();
      }
    },
    [fetch, reload, toaster, t, orgId]
  );

  // Resolves true when the draft was made (so a caller can move on).
  const onApprove = useCallback(
    async (idea: IdeaItem, force = false): Promise<boolean> => {
      setBusy(idea.id);
      try {
        const res = await fetch(`${ideaPath(idea, orgId)}/approve`, {
          method: 'POST',
          body: JSON.stringify(force ? { force: true } : {}),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          const elsewhere = isElsewhere(idea, orgId)
            ? { id: idea.workspaceId!, name: idea.workspaceName || '' }
            : undefined;
          if (!body.existing) {
            const and = t('ideas_and', 'and');
            const done = [
              elsewhere
                ? t('ideas_ws_drafted_in', 'In {{workspace}}:', {
                    workspace: elsewhere.name,
                  })
                : '',
              t('ideas_draft_made_for', 'Draft made for {{platforms}}.', {
                platforms: platformList(body.platforms || [], and),
              }),
              body.skippedPlatforms?.length
                ? t('ideas_draft_skipped', 'No channel for {{platforms}}.', {
                    platforms: platformList(body.skippedPlatforms, and),
                  })
                : '',
              body.warning ? warningText(body.warning) : '',
            ]
              .filter(Boolean)
              .join(' ');
            toaster.show(done, 'success');
            // stays on the page after the toast and the editor are gone
            if (body.group) {
              setMade({ text: done, group: body.group, elsewhere });
            }
          }
          reload();
          if (body.group) {
            if (!elsewhere) {
              await openDraft(body.group);
            } else {
              if (body.existing) {
                setMade({
                  text: t(
                    'ideas_ws_has_draft',
                    'This idea already has a draft in {{workspace}}.',
                    { workspace: elsewhere.name }
                  ),
                  group: body.group,
                  elsewhere,
                });
              }
              await switchTo(elsewhere);
            }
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
    [fetch, reload, openDraft, toaster, t, orgId, warningText, switchTo]
  );

  const onMore = useCallback(
    async (idea: IdeaItem) => {
      setBusy(idea.id);
      try {
        await fetch(`${ideaPath(idea, orgId)}/feedback`, {
          method: 'POST',
          body: JSON.stringify({ kind: 'more' }),
        });
      } finally {
        setBusy(null);
        reload();
      }
    },
    [fetch, reload, orgId]
  );

  const onDrop = useCallback(
    async (idea: IdeaItem, reason: string) => {
      const ok = await patch(idea, { status: 'dropped', reason });
      if (ok) {
        setUndo({ id: idea.id, workspaceId: idea.workspaceId });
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
    await patch(undo as IdeaItem, { status: 'new' });
    setUndo(null);
    return id;
  }, [undo, patch]);

  const onMarkMade = useCallback(
    (idea: IdeaItem) => {
      patch(idea, { status: 'made' });
    },
    [patch]
  );

  // a deleted draft can be made again from the same button
  const onOpenDraft = useCallback(
    (idea: IdeaItem) => {
      if (!idea.draftGroup) return;
      if (isElsewhere(idea, orgId)) {
        switchTo({ id: idea.workspaceId!, name: idea.workspaceName || '' });
        return;
      }
      openDraft(idea.draftGroup, async () => {
        if (
          await deleteDialog(
            t('ideas_draft_deleted', 'The draft was deleted. Make a new one?'),
            t('ideas_draft_again', 'Make a new draft')
          )
        ) {
          await onApprove(idea);
        }
      });
    },
    [openDraft, onApprove, switchTo, t, orgId]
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
    onSend,
    switchTo,
    made,
    openDraft,
  };
};
