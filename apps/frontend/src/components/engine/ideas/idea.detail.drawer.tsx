'use client';

import React, { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  IdeaItem,
  platformName,
} from '@gitroom/frontend/components/engine/ideas/idea.view';

// Factors, provenance and blueprint note for one idea. Shown inside the
// shared modal, so it is a full-width sheet on a phone.
export const IdeaDetail: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  const factors = Object.entries(idea.factors || {});
  return (
    <div className="flex flex-col gap-[16px] text-[14px]">
      <div>
        <div className="font-[600] text-[16px]">{idea.topic}</div>
        {!!idea.claim && (
          <div className="text-textItemBlur">{idea.claim}</div>
        )}
      </div>

      <div>
        <div className="font-[600] pb-[4px]">
          {t('ideas_detail_factors', 'How the score is made')}
        </div>
        {factors.length ? (
          <ul className="flex flex-col gap-[4px]">
            {factors.map(([name, f]) => (
              <li key={name}>
                <span className="font-[600]">{name}</span>{' '}
                <span className="text-textItemBlur">
                  ({f.value.toFixed(2)} x {f.weight.toFixed(2)}): {f.reason}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-textItemBlur">
            {idea.score === null
              ? t('ideas_score_none', 'No score: this idea is no longer a live opportunity')
              : (idea.why || []).join(', ')}
          </div>
        )}
      </div>

      <div>
        <div className="font-[600] pb-[4px]">
          {t('ideas_detail_provenance', 'Where this came from')}
        </div>
        <div className="text-textItemBlur">
          {idea.provenance?.engine || '-'}
          {idea.provenance?.generated_at
            ? ` · ${new Date(idea.provenance.generated_at).toLocaleString()}`
            : ''}
          {' · '}
          {platformName(idea.sourcePlatform)}
        </div>
      </div>

      {!!idea.blueprintRef && (
        <div className="text-textItemBlur">
          {t('ideas_detail_blueprint', 'Structure notes are available')}
        </div>
      )}
    </div>
  );
};
