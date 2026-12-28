'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  InboxComment,
  InboxThread,
  useJsonRequest,
} from '@gitroom/frontend/components/engine/comments/use.comments';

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
        <span className="truncate">
          {thread.channel.name} · {thread.post?.content}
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
          canLike={thread.channel.providerIdentifier === 'facebook'}
          refresh={refresh}
        />
      ))}
    </div>
  );
};

const CommentRow: FC<{
  comment: InboxComment;
  canLike: boolean;
  refresh: () => void;
}> = ({ comment, canLike, refresh }) => {
  const t = useT();
  const request = useJsonRequest();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (e) {
      setMessage((e as Error).message);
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
                  await request(`/comments/${comment.id}/reply`, { text });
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
