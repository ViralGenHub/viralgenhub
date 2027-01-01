'use client';

import React, { FC, useCallback, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  canApprove,
  DROP_REASONS,
  hasDraft,
  isWordsOnly,
  FACTOR_LABELS,
  balanceText,
  IdeaItem,
  IdeaWorkspace,
  isCopy,
  platformName,
  safeEmbedUrl,
  safeHttpsUrl,
  soundSummary,
  whyLines,
} from '@gitroom/frontend/components/engine/ideas/idea.view';
import {
  IdeaOdds,
  IdeaWorkspaceLines,
  SendIdea,
} from '@gitroom/frontend/components/engine/ideas/idea.card';
import {
  AnalysisPanel,
  CopyForAi,
} from '@gitroom/frontend/components/engine/ideas/idea.analysis';

export // Nothing from the platform loads until the user clicks: a poster stands in
// for the official player.
const OriginalPlayer: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(() => setLoaded(true), []);
  const embed = safeEmbedUrl(idea.sourceEmbedUrl);
  const thumb = safeHttpsUrl(idea.sourceThumbnailUrl);
  const platform = platformName(idea.sourcePlatform);
  if (!embed && !idea.sourceUrl) {
    return null;
  }
  return (
    <div className="flex flex-col gap-[8px]" data-testid="idea-original">
      <div className="font-[600]">{t('ideas_original', 'Original')}</div>
      {!!embed &&
        (loaded ? (
          <iframe
            src={embed}
            title={idea.topic}
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            allow="encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
            className="w-full h-[420px] max-h-[70vh] rounded-[8px] border border-newTableBorder bg-black"
          />
        ) : (
          <button
            type="button"
            onClick={load}
            className="relative w-full h-[240px] rounded-[8px] overflow-hidden border border-newTableBorder bg-black/30 flex items-center justify-center"
          >
            {!!thumb && (
              <img
                src={thumb}
                alt={idea.topic}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-contain"
              />
            )}
            <span className="relative rounded-[8px] bg-btnPrimary text-white font-[600] px-[16px] py-[8px]">
              {t('ideas_play_original', 'Play original here')}
            </span>
          </button>
        ))}
      {!!idea.sourceUrl && (
        <a
          href={idea.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {t('ideas_open_on', 'Open on {{platform}}', { platform })}
        </a>
      )}
    </div>
  );
};

const SoundPanel: FC<{ idea: IdeaItem }> = ({ idea }) => {
  const t = useT();
  const s = idea.sound;
  if (!s) {
    return null;
  }
  const lines: string[] = [];
  const summary = soundSummary(s);
  if (summary) {
    lines.push(summary);
  }
  if (s.voice) {
    if (!s.voice.present) {
      lines.push(t('ideas_sound_voice_none', 'Voice: no voice-over'));
    } else {
      const bits = [
        s.voice.style,
        s.voice.wpm
          ? t('ideas_sound_wpm', '{{wpm}} words a minute', { wpm: s.voice.wpm })
          : null,
      ].filter(Boolean);
      lines.push(
        `${t('ideas_sound_voice', 'Voice')}: ${bits.join(', ') || t('ideas_sound_present', 'yes')}`
      );
      if (s.voice.hook_line) {
        lines.push(
          t('ideas_sound_opening_line', 'Opening line: {{line}}', {
            line: `\u201C${s.voice.hook_line}\u201D`,
          })
        );
      }
    }
  }
  if (s.music) {
    if (!s.music.present) {
      lines.push(t('ideas_sound_music_none', 'Music: none'));
    } else {
      const bits = [
        s.music.mood,
        s.music.genre,
        s.music.tempo
          ? t('ideas_sound_tempo', '{{tempo}} tempo', { tempo: s.music.tempo })
          : null,
        s.music.build_at_s !== null && s.music.build_at_s !== undefined
          ? t('ideas_sound_build', 'builds at {{s}}s', { s: s.music.build_at_s })
          : null,
      ].filter(Boolean);
      lines.push(
        `${t('ideas_sound_music', 'Music')}: ${bits.join(', ') || t('ideas_sound_present', 'yes')}`
      );
    }
  }
  if (s.sfx) {
    lines.push(`${t('ideas_sound_sfx', 'Sound effects')}: ${s.sfx}`);
  }
  const bal = balanceText(s.balance);
  if (bal) {
    lines.push(t(bal[0], bal[1]));
  }
  if (s.platform_sound?.name) {
    lines.push(
      `${t('ideas_sound_platform', 'Platform sound')}: ${s.platform_sound.name}`
    );
  }
  const psUrl = safeHttpsUrl(s.platform_sound?.url);
  return (
    <div className="flex flex-col gap-[4px]" data-testid="idea-sound">
      <div className="font-[600]">{t('ideas_sound', 'Sound')}</div>
      <ul className="flex flex-col gap-[2px] text-textItemBlur">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {!!psUrl && (
        <a
          href={psUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {t('ideas_sound_platform_open', 'Open the platform sound')}
        </a>
      )}
      <div className="text-textItemBlur italic">
        {t(
          'ideas_sound_note',
          'Use our own voice and music \u2014 this is for reference.'
        )}
      </div>
    </div>
  );
};

// Factors, odds, source and actions for one idea. Shown inside the shared
// modal (a full-width sheet on a phone) and as the right-hand pane of the
// Triage view.
export const IdeaDetail: FC<{
  idea: IdeaItem;
  onApprove?: (idea: IdeaItem) => void;
  onOpenDraft?: (idea: IdeaItem) => void;
  onDrop?: (idea: IdeaItem, reason: string) => void;
  // the Triage pane draws its own action bar (with key hints)
  hideActions?: boolean;
  sendTargets?: IdeaWorkspace[];
  onSend?: (idea: IdeaItem, target: IdeaWorkspace) => void;
}> = ({ idea, onApprove, onOpenDraft, onDrop, hideActions, sendTargets, onSend }) => {
  const t = useT();
  const factors = Object.entries(idea.factors || {});
  const canAct =
    !hideActions && (idea.status === 'NEW' || idea.status === 'APPROVED');
  const sourceName = idea.sourceChannel || platformName(idea.sourcePlatform);
  return (
    <div className="flex flex-col gap-[16px] text-[14px]">
      <IdeaWorkspaceLines idea={idea} />
      {isWordsOnly(idea) && (
        <div className="text-red-400">
          {t('ideas_words_only', 'Words only, needs a picture or video')}
        </div>
      )}
      <OriginalPlayer idea={idea} />
      <AnalysisPanel idea={idea} />
      <SoundPanel idea={idea} />
      <div>
        <CopyForAi idea={idea} />
      </div>

      {!!idea.claim && (
        <div>
          <div className="font-[600] pb-[4px]">
            {t('ideas_our_angle', 'Our angle')}
          </div>
          <div>{idea.claim}</div>
        </div>
      )}
      {!!idea.sourceHook && (
        <div className="text-textItemBlur text-[13px]">
          <span className="font-[600]">
            {t('ideas_their_caption', 'Their caption')}:
          </span>{' '}
          {idea.sourceHook}
        </div>
      )}

      {isCopy(idea) ? (
        <div className="text-textItemBlur">
          {t('ideas_ws_copied', 'Copied from another workspace')}
        </div>
      ) : (
        <>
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
        </>
      )}

      {!!idea.blueprintRef && (
        <div className="text-textItemBlur">
          {t('ideas_detail_blueprint', 'Structure notes are available')}
        </div>
      )}

      {!!onSend && idea.status !== 'DROPPED' && (
        <SendIdea idea={idea} targets={sendTargets || []} onSend={onSend} />
      )}

      {canAct && (
        <div className="flex flex-wrap gap-[8px] pt-[4px]">
          {!!onOpenDraft && hasDraft(idea) && (
            <button
              type="button"
              onClick={() => onOpenDraft(idea)}
              className="h-[36px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600]"
            >
              {t('ideas_open_draft', 'Open draft')}
            </button>
          )}
          {!!onApprove && canApprove(idea) && (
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
