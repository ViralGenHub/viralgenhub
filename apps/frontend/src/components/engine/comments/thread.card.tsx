'use client';

import { FC, useState } from 'react';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  InboxComment,
  InboxThread,
  useJsonRequest,
} from '@gitroom/frontend/components/engine/comments/use.comments';
import {
  ChannelTag,
  usePlatformMessage,
} from '@gitroom/frontend/components/engine/comments/channel.tag';

const button =
  'h-[32px] px-[12px] rounded-[8px] border border-newTableBorder text-[13px] disabled:opacity-50';

// Comment text is written by strangers: it is only ever rendered as text.
export const ThreadCard: FC<{ thread: InboxThread; refresh: () => void }> = ({
  thread,
  refresh,
}) => {
  const t = useT();
  return (
    <div className="flex flex-col gap-[8px] rounded-[12px] border border-newTableBorder p-[16px]">
      <div className="flex justify-between gap-[8px] text-[12px] text-textItemBlur">
        <span className="flex items-center gap-[6px] min-w-0">
          <span className="shrink-0">
            <ChannelTag channel={thread.channel} />
          </span>
          <span className="truncate">· {thread.post?.content}</span>
        </span>
        {thread.post?.releaseURL && (
          <a href={thread.post.releaseURL} target="_blank" rel="noreferrer">
            {t('comments_open_post', 'Open post')}
          </a>
        )}
      </div>
      {thread.comments.map((comment) => (
        <CommentRow
          key={comment.id}
          comment={comment}
          provider={thread.channel.providerIdentifier}
          canLike={thread.channel.providerIdentifier === 'facebook'}
          refresh={refresh}
        />
      ))}
    </div>
  );
};

const CommentRow: FC<{
  comment: InboxComment;
  provider: string;
  canLike: boolean;
  refresh: () => void;
}> = ({ comment, provider, canLike, refresh }) => {
  const t = useT();
  const request = useJsonRequest();
  const canSuggest = !!useUser()?.engineUi?.suggestions;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const platformMessage = usePlatformMessage();

  const reasonText = (reason: string, readyAt?: string) =>
    ({
      already_answered: t('comments_r_answered', 'You have already answered here.'),
      viewer_answered: t('comments_r_viewer', 'Another viewer has already answered well.'),
      wait: `${t('comments_r_wait', 'Criticism: give others time first. Try again after')} ${
        readyAt ? new Date(readyAt).toLocaleString() : ''
      }`,
      spam: t('comments_r_spam', 'This looks like spam.'),
      sensitive: t('comments_r_sensitive', 'Sensitive subject: no suggestion. This one is yours.'),
      rejected: t('comments_r_rejected', 'No suitable draft this time.'),
      needs_person: t(
        'comments_r_needs_person',
        'We could not answer this from your post or saved facts. Please answer it yourself.'
      ),
      no_reply: t('comments_r_none', 'Better left without a reply.'),
      limit: t('comments_r_limit', 'This month’s suggestions are used up.'),
      budget: t(
        'comments_r_budget',
        'This month’s AI budget is used up. Suggestions start again next month; you can still reply yourself.'
      ),
      ai_off: t('comments_r_off', 'Suggestions are not available right now.'),
      ai_platform: t(
        'comments_r_platform',
        'Suggestions are not available for YouTube comments. You can still reply yourself.'
      ),
      ai_error: t('comments_r_error', 'Suggestion failed. Try again.'),
    })[reason] || reason;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (e) {
      setMessage(platformMessage(provider, (e as Error).message));
    }
    setBusy(false);
  };

  return (
    <div
      className={
        comment.isOurs
          ? 'ms-[24px] rounded-[8px] bg-newBgColor p-[10px]'
          : 'p-[2px]'
      }
    >
      <div className="text-[12px] text-textItemBlur">
        {comment.isOurs
          ? t('comments_you', 'You')
          : comment.authorName || t('comments_viewer', 'Viewer')}
        {' · '}
        {new Date(comment.commentedAt).toLocaleString()}
        {!comment.isOurs && ` · ${t(`comments_cat_${comment.category}`, comment.category)}`}
      </div>
      <div className="text-[14px] whitespace-pre-wrap break-words">
        {comment.text}
      </div>
      {!!comment.translation && (
        <div className="text-[13px] text-textItemBlur whitespace-pre-wrap">
          {t('comments_translation', 'Translation')}: {comment.translation}
        </div>
      )}
      {!comment.isOurs && (
        <div className="flex gap-[8px] mt-[4px] flex-wrap">
          {canSuggest && comment.category !== 'spam' && (
            <button
              className={button}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const res = await request(`/comments/${comment.id}/suggest`, {});
                  if (res.suggestion) {
                    setText(res.suggestion);
                    setOpen(true);
                  } else if (res.reason) {
                    setMessage(reasonText(res.reason, res.readyAt));
                  }
                  refresh();
                })
              }
            >
              {comment.category === 'sensitive'
                ? t('comments_translate', 'Translate')
                : t('comments_suggest', 'Suggest reply')}
            </button>
          )}
          <button className={button} onClick={() => setOpen(!open)}>
            {t('comments_reply', 'Reply')}
          </button>
          {canLike && comment.category !== 'sensitive' && (
            <button
              className={button}
              disabled={busy || comment.liked}
              onClick={() =>
                run(async () => {
                  await request(`/comments/${comment.id}/like`, {});
                  refresh();
                })
              }
            >
              {comment.liked
                ? t('comments_liked', 'Liked')
                : t('comments_like', 'Like as Page')}
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="flex flex-col gap-[8px] mt-[8px]">
          <textarea
            className="w-full min-h-[70px] rounded-[8px] border border-newTableBorder bg-newBgColor p-[8px] text-[14px]"
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div>
            <button
              className={button}
              disabled={busy || !text.trim()}
              onClick={() =>
                run(async () => {
                  try {
                    await request(`/comments/${comment.id}/reply`, { text });
                  } catch (e) {
                    if (
                      (e as Error).message !== 'already_replied' ||
                      !window.confirm(
                        t(
                          'comments_reply_again',
                          'This comment already has a reply from you. Send another one?'
                        )
                      )
                    ) {
                      throw e;
                    }
                    await request(`/comments/${comment.id}/reply`, {
                      text,
                      confirm: true,
                    });
                  }
                  setText('');
                  setOpen(false);
                  refresh();
                })
              }
            >
              {t('comments_send', 'Send reply')}
            </button>
          </div>
        </div>
      )}
      {!!message && <div className="text-[13px] text-red-400">{message}</div>}
    </div>
  );
};
