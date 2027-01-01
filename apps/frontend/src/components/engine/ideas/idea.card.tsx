'use client';

import React, { FC, useCallback, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  canApprove,
  DROP_REASONS,
  expiryView,
  hasDraft,
  IdeaItem,
  IdeaWorkspace,
  isCopy,
  isWordsOnly,
  oddsQualified,
  oddsView,
  outlierX,
  platformName,
  remainingText,
  safeHttpsUrl,
  scoreText,
  soundSummary,
  whyLines,
} from '@gitroom/frontend/components/engine/ideas/idea.view';

// which workspace an idea is in, and the sister-brand warning
export const IdeaWorkspaceLines: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  return (
    <>
      {!!idea.workspaceName && (
        <div data-testid="idea-workspace">
          <span className="rounded-[6px] border border-newTableBorder px-[6px] py-[2px] text-[12px]">
            <span className="sr-only">
              {t('ideas_ws_label', 'Workspace')}:{' '}
            </span>
            {idea.workspaceName}
          </span>
        </div>
      )}
      {!!idea.warning && (
        <div role="note" className="text-red-400" data-testid="idea-warning">
          {t(
            'ideas_ws_similar',
            'Similar topic in {{workspace}} in the last 14 days: {{topic}}',
            {
              workspace: idea.warning.workspaceName,
              topic: idea.warning.topic,
            }
          )}
        </div>
      )}
    </>
  );
};

export const SendIdea: FC<{
  idea: IdeaItem;
  targets: IdeaWorkspace[];
  busy?: boolean;
  onSend: (idea: IdeaItem, target: IdeaWorkspace) => void;
}> = ({ idea, targets, busy, onSend }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!targets.length) {
    return null;
  }
  return (
    <div
      className="flex flex-col gap-[4px] items-start"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        disabled={busy}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="min-h-[32px] px-[12px] rounded-[8px] border border-newTableBorder disabled:opacity-50"
      >
        {t('ideas_ws_send', 'Send to another workspace')} ▾
      </button>
      {open && (
        <ul className="flex flex-col rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[4px]">
          {targets.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                aria-label={t('ideas_ws_send_to', 'Send to {{workspace}}', {
                  workspace: w.name,
                })}
                className="w-full text-start px-[8px] py-[6px] rounded-[6px] hover:bg-boxHover"
                onClick={() => {
                  setOpen(false);
                  onSend(idea, w);
                }}
              >
                {w.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const IdeaOdds: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  const targets = oddsQualified(idea);
  if (!targets.length) {
    return (
      <div className="text-textItemBlur">
        {t('ideas_odds_none', 'Not enough cross-platform history yet')}
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-[2px] text-textItemBlur">
      {targets.map((tp) => {
        const o = oddsView(tp);
        return (
          <li key={tp.platform}>
            {t(
              'ideas_odds_chance',
              '{{to}}: {{pct}}% chance (from {{n}} past cases)',
              { to: o.to, pct: o.pct, n: o.n }
            )}
          </li>
        );
      })}
    </ul>
  );
};

export const IdeaCard: FC<{
  idea: IdeaItem;
  busy: boolean;
  onApprove: (idea: IdeaItem) => void;
  onMore: (idea: IdeaItem) => void;
  onDrop: (idea: IdeaItem, reason: string) => void;
  onMarkMade: (idea: IdeaItem) => void;
  onOpen: (idea: IdeaItem) => void;
  onOpenDraft: (idea: IdeaItem) => void;
  sendTargets?: IdeaWorkspace[];
  onSend?: (idea: IdeaItem, target: IdeaWorkspace) => void;
}> = ({
  idea,
  busy,
  onApprove,
  onMore,
  onDrop,
  onMarkMade,
  onOpen,
  onOpenDraft,
  sendTargets,
  onSend,
}) => {
  const t = useT();
  const [dropOpen, setDropOpen] = useState(false);
  const expiry = expiryView(idea.expiresAt);
  const x = outlierX(idea.sourceOutlier);
  const expired = expiry.kind === 'expired';
  const toggleDrop = useCallback(() => setDropOpen((v) => !v), []);
  const thumb = safeHttpsUrl(idea.sourceThumbnailUrl);
  const sound = soundSummary(idea.sound);
  const copy = isCopy(idea);

  return (
    <div
      className={clsx(
        'flex flex-col gap-[8px] p-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor text-[13px]',
        expired && idea.status === 'NEW' && 'opacity-75'
      )}
      data-testid="idea-card"
    >
      {!!thumb && (
        <button
          type="button"
          onClick={() => onOpen(idea)}
          className="relative block w-full max-h-[200px] overflow-hidden rounded-[8px] bg-black/20"
          data-testid="idea-thumbnail"
        >
          <img
            src={thumb}
            alt={idea.topic}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full max-h-[200px] object-contain"
          />
          <span className="absolute start-[6px] top-[6px] rounded-[6px] bg-black/70 text-white text-[11px] px-[6px] py-[2px]">
            {platformName(idea.sourcePlatform)}
          </span>
        </button>
      )}
      <button
        type="button"
        onClick={() => onOpen(idea)}
        className="text-start font-[600] text-[14px] hover:underline"
      >
        {idea.topic}
      </button>
      <IdeaWorkspaceLines idea={idea} />
      {!!idea.claim && (
        <div className="text-textItemBlur italic">
          {'\u201C'}
          {idea.claim}
          {'\u201D'}
        </div>
      )}
      {!!sound && (
        <div className="text-textItemBlur" data-testid="idea-sound-line">
          {t('ideas_sound_line', 'Sound: {{summary}}', { summary: sound })}
        </div>
      )}

      {copy ? (
        <div className="text-textItemBlur">
          {t('ideas_ws_copied', 'Copied from another workspace')}
        </div>
      ) : (
        <>
          <div className="text-textItemBlur">
            {t('ideas_source', 'Source')}:{' '}
            {idea.sourceUrl ? (
              <a
                href={idea.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                {idea.sourceChannel || platformName(idea.sourcePlatform)}
              </a>
            ) : (
              idea.sourceChannel || platformName(idea.sourcePlatform)
            )}
            {x !== null && (
              <>
                {' · '}
                {t('ideas_outlier', '{{x}}x the channel median', { x })}
              </>
            )}
          </div>

          <div>
            {idea.score === null ? (
              <span className="text-textItemBlur">
                {t('ideas_score_none', 'No score: this idea is no longer a live opportunity')}
              </span>
            ) : (
              <>
                <span className="font-[600]">
                  {t('ideas_score', 'Score {{score}}', {
                    score: scoreText(idea.score),
                  })}
                </span>
              </>
            )}
          </div>
          {idea.score !== null && !!whyLines(idea).length && (
            <ul className="flex flex-col gap-[2px] text-textItemBlur">
              {whyLines(idea)
                .slice(0, 2)
                .map((w) => (
                  <li key={w}>{w}</li>
                ))}
            </ul>
          )}
        </>
      )}

      <div
        className={clsx(
          expiry.kind === 'soon' && 'text-red-400',
          expiry.kind === 'expired' && 'text-textItemBlur',
          (expiry.kind === 'later' || expiry.kind === 'evergreen') &&
            'text-textItemBlur'
        )}
      >
        {expiry.kind === 'evergreen' && t('ideas_evergreen', 'Evergreen')}
        {expiry.kind === 'expired' &&
          t('ideas_expired_on', 'Expired {{date}}', {
            date: expiry.at.toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'short',
            }),
          })}
        {(expiry.kind === 'soon' || expiry.kind === 'later') &&
          t('ideas_expires_in', 'Expires in {{time}}', {
            time: remainingText(expiry),
          })}
      </div>

      {!copy && <IdeaOdds idea={idea} />}

      {isWordsOnly(idea) && (
        <div className="text-red-400" data-testid="idea-words-only">
          {t('ideas_words_only', 'Words only, needs a picture or video')}
        </div>
      )}

      <div className="flex flex-wrap gap-[6px] pt-[4px]">
        {canApprove(idea) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onApprove(idea)}
            className="h-[32px] px-[12px] rounded-[8px] bg-btnPrimary text-white font-[600] disabled:opacity-50"
          >
            {t('ideas_approve', 'Approve and make draft')}
          </button>
        )}
        {hasDraft(idea) && (
          <button
            type="button"
            onClick={() => onOpenDraft(idea)}
            className="h-[32px] px-[12px] rounded-[8px] bg-btnPrimary text-white font-[600]"
          >
            {t('ideas_open_draft', 'Open draft')}
          </button>
        )}
        {idea.status === 'APPROVED' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onMarkMade(idea)}
            className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder"
          >
            {t('ideas_mark_made', 'Mark as made')}
          </button>
        )}
        {idea.status === 'NEW' &&
          (idea.feedback === 'more' ? (
            <span
              className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder inline-flex items-center text-textItemBlur"
              title={t(
                'ideas_more_done_hint',
                'You already asked for more ideas like this one'
              )}
            >
              {t('ideas_more_done', 'More like this: asked')} ✓
            </span>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => onMore(idea)}
              className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder disabled:opacity-50"
            >
              {t('ideas_more', 'More like this')}
            </button>
          ))}
        {(idea.status === 'NEW' || idea.status === 'APPROVED') && (
          <div className="relative">
            <button
              type="button"
              disabled={busy}
              onClick={toggleDrop}
              className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder"
            >
              {t('ideas_drop', 'Drop')} ▾
            </button>
            {dropOpen && (
              <div className="absolute z-[10] start-0 top-[36px] min-w-[170px] flex flex-col rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[4px]">
                {DROP_REASONS.map(([value, key, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="text-start px-[8px] py-[6px] rounded-[6px] hover:bg-boxHover"
                    onClick={() => {
                      setDropOpen(false);
                      onDrop(idea, value);
                    }}
                  >
                    {t(key, label)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {!!onSend && idea.status !== 'DROPPED' && (
          <SendIdea
            idea={idea}
            targets={sendTargets || []}
            busy={busy}
            onSend={onSend}
          />
        )}
      </div>
    </div>
  );
};
