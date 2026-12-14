'use client';

import React, { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  FACTOR_LABELS,
  IdeaItem,
  platformName,
  whyLines,
} from '@gitroom/frontend/components/engine/ideas/idea.view';
import { IdeaOdds } from '@gitroom/frontend/components/engine/ideas/idea.card';

const DROP_REASONS = [
  ['off_niche', 'ideas_drop_reason_off_niche', 'Off niche'],
  ['covered', 'ideas_drop_reason_covered', 'Already covered'],
  ['slow', 'ideas_drop_reason_slow', 'Too slow to make'],
  ['other', 'ideas_drop_reason_other', 'Other'],
] as const;

// Factors, odds, source and actions for one idea. Shown inside the shared
// modal, so it is a full-width sheet on a phone.
export const IdeaDetail: FC<{
  idea: IdeaItem;
  onApprove?: (idea: IdeaItem) => void;
  onDrop?: (idea: IdeaItem, reason: string) => void;
}> = ({ idea, onApprove, onDrop }) => {
  const t = useT();
  const factors = Object.entries(idea.factors || {});
  const canAct = idea.status === 'NEW' || idea.status === 'APPROVED';
  const sourceName = idea.sourceChannel || platformName(idea.sourcePlatform);
  return (
    <div className="flex flex-col gap-[16px] text-[14px]">
      {!!idea.claim && <div className="text-textItemBlur">{idea.claim}</div>}

      <div>
        <div className="font-[600] pb-[4px]">
          {t('ideas_detail_factors', 'How the score is made')}
        </div>
        {factors.length ? (
          <ul className="flex flex-col gap-[4px]">
            {factors.map(([name, f]) => {
              const label = FACTOR_LABELS[name];
              return (
                <li key={name}>
                  <span className="font-[600]">
                    {label ? t(label[0], label[1]) : name}
                  </span>{' '}
                  <span className="text-textItemBlur">
                    ({Number(f?.value ?? 0).toFixed(2)} x{' '}
                    {Number(f?.weight ?? 0).toFixed(2)}): {f?.reason}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="text-textItemBlur">
            {idea.score === null
              ? t('ideas_score_none', 'No score: this idea is no longer a live opportunity')
              : whyLines({ why: idea.why, sourceOutlier: null }).join('. ')}
          </div>
        )}
      </div>

      <IdeaOdds idea={idea} />

      <div>
        <div className="font-[600] pb-[4px]">
          {t('ideas_detail_provenance', 'Where this came from')}
        </div>
        <div className="text-textItemBlur">
          {t('ideas_engine_name', 'Outlier Engine')}
          {idea.provenance?.generated_at
            ? ` · ${new Date(idea.provenance.generated_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
            : ''}
          {' · '}
          {idea.sourceUrl ? (
            <a
              href={idea.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {sourceName}
            </a>
          ) : (
            sourceName
          )}
          {' · '}
          {platformName(idea.sourcePlatform)}
        </div>
      </div>

      {!!idea.blueprintRef && (
        <div className="text-textItemBlur">
          {t('ideas_detail_blueprint', 'Structure notes are available')}
        </div>
      )}

      {canAct && (
        <div className="flex flex-wrap gap-[8px] pt-[4px]">
          {!!onApprove && (
            <button
              type="button"
              onClick={() => onApprove(idea)}
              className="h-[36px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600]"
            >
              {t('ideas_approve', 'Approve and make draft')}
            </button>
          )}
          {!!onDrop &&
            DROP_REASONS.map(([value, key, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => onDrop(idea, value)}
                className="h-[36px] px-[12px] rounded-[8px] border border-newTableBorder"
              >
                {t('ideas_drop', 'Drop')}: {t(key, label)}
              </button>
            ))}
        </div>
      )}
    </div>
  );
};
