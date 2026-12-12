'use client';

import React, { FC, useCallback, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  expiryView,
  IdeaItem,
  oddsTargets,
  oddsView,
  outlierX,
  platformName,
  remainingText,
  scoreText,
  whyLines,
} from '@gitroom/frontend/components/engine/ideas/idea.view';

const DROP_REASONS = [
  ['off_niche', 'ideas_drop_reason_off_niche', 'Off niche'],
  ['covered', 'ideas_drop_reason_covered', 'Already covered'],
  ['slow', 'ideas_drop_reason_slow', 'Too slow to make'],
  ['other', 'ideas_drop_reason_other', 'Other'],
] as const;

export const IdeaOdds: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  const targets = oddsTargets(idea);
  if (!targets.length) {
    return null;
  }
  return (
    <ul className="flex flex-col gap-[2px] text-textItemBlur">
      {targets.map((tp) => {
        const o = oddsView(tp);
        return (
          <li key={tp.platform}>
            {o.thin
              ? t('ideas_odds_thin', '{{to}}: not enough history (n={{n}})', {
                  to: o.to,
                  n: o.n,
                })
              : t(
                  'ideas_odds',
                  '{{from}} hits also did 2x or more on {{to}} {{pct}}% of the time (n={{n}})',
                  {
                    from: platformName(idea.sourcePlatform),
                    to: o.to,
                    pct: o.pct,
                    n: o.n,
                  }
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
}> = ({ idea, busy, onApprove, onMore, onDrop, onMarkMade, onOpen, onOpenDraft }) => {
  const t = useT();
  const [dropOpen, setDropOpen] = useState(false);
  const expiry = expiryView(idea.expiresAt);
  const x = outlierX(idea.sourceOutlier);
  const expired = expiry.kind === 'expired';
  const canApprove = idea.status === 'NEW' || idea.status === 'APPROVED';
  const toggleDrop = useCallback(() => setDropOpen((v) => !v), []);

  return (
    <div
      className={clsx(
        'flex flex-col gap-[8px] p-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor text-[13px]',
        expired && idea.status === 'NEW' && 'opacity-60'
      )}
      data-testid="idea-card"
    >
      <button
        type="button"
        onClick={() => onOpen(idea)}
        className="text-start font-[600] text-[14px] hover:underline"
      >
        {idea.topic}
      </button>
      {!!idea.claim && <div className="text-textItemBlur">{idea.claim}</div>}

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
            {!!whyLines(idea).length && (
              <span className="text-textItemBlur">
                {' · '}
                {t('ideas_why', 'Why')}: {whyLines(idea).slice(0, 2).join(', ')}
              </span>
            )}
          </>
        )}
      </div>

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

      <IdeaOdds idea={idea} />

      <div className="flex flex-wrap gap-[6px] pt-[4px]">
        {canApprove && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onApprove(idea)}
            className="h-[32px] px-[12px] rounded-[8px] bg-btnPrimary text-white font-[600] disabled:opacity-50"
          >
            {t('ideas_approve', 'Approve and make draft')}
          </button>
        )}
        {idea.status === 'APPROVED' && !!idea.draftGroup && (
          <button
            type="button"
            onClick={() => onOpenDraft(idea)}
            className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder"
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
                    className="text-start px-[8px] py-[6px] rounded-[6px] hover:bg-boxFocused"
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
      </div>
    </div>
  );
};
