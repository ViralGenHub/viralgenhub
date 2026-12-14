'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { platformName } from '@gitroom/frontend/components/engine/ideas/idea.view';
import {
  allMissed,
  CellState,
  cellState,
  channelLabel,
  compactNumber,
  plainText,
  shortDate,
} from '@gitroom/frontend/components/engine/results/results.format';
import {
  ResultPost,
} from '@gitroom/frontend/components/engine/results/use.results';

const AGES = [1, 24, 72, 168];

const compact = (n: number) => compactNumber(n);

const Cell: FC<{ post: ResultPost; state: CellState }> = ({ post, state }) => {
  const t = useT();
  const platform = platformName(post.channel.providerIdentifier);
  if (state.kind === 'value') {
    const unit =
      state.metric === 'likes'
        ? t('results_unit_likes', 'likes')
        : state.metric === 'engagements'
          ? t('results_unit_engagements_full', 'Engagements (likes, replies, reposts)')
          : t('results_unit_views', 'views');
    return (
      <span title={unit}>
        {state.value === null ? '-' : compact(state.value)}
        {state.metric === 'likes' ? ' l' : ''}
        {state.metric === 'engagements'
          ? ` ${t('results_unit_engagements_short', 'eng.')}`
          : ''}
      </span>
    );
  }
  if (state.kind === 'missed') {
    return (
      <span
        title={t(
          'results_missed_title',
          'Missed: published before tracking started or the window passed'
        )}
      >
        –
      </span>
    );
  }
  if (state.kind === 'nodata') {
    return (
      <span
        className="text-textColor/70"
        title={
          state.reason ||
          t('results_no_data_title', '{{platform}} gave no numbers', {
            platform,
          })
        }
      >
        {state.reason ? (
          <span className="line-clamp-3 max-w-[180px] text-[12px]">
            {state.reason}
          </span>
        ) : (
          t('results_no_data', 'no data')
        )}
      </span>
    );
  }
  return (
    <span className="text-textColor/70">
      {t('results_due_on', 'due {{date}}', { date: state.at })}
    </span>
  );
};

const Comparison: FC<{ post: ResultPost }> = ({ post }) => {
  const t = useT();
  const c = post.comparison;
  if (post.isStory) {
    return (
      <span className="text-textColor/70">
        {t(
          'results_story_not_compared',
          'Stories are not compared (no lasting views)'
        )}
      </span>
    );
  }
  if (!c) {
    return (
      <span className="text-textColor/70">
        {t('results_not_measured', 'Not measured yet')}
      </span>
    );
  }
  if (c.ratio === null) {
    return (
      <span
        title={t(
          'results_ratio_thin_at',
          'Not enough history at {{age}} h (n={{n}})',
          { age: c.ageHours, n: c.baselineN ?? 0 }
        )}
      >
        {t('results_too_few', 'Too few posts on this channel to compare yet')}
      </span>
    );
  }
  return (
    <span>
      {t(
        'results_ratio_at',
        '{{x}}x your {{platform}} median at {{age}} h (n={{n}})',
        {
          x: c.ratio,
          platform: platformName(post.channel.providerIdentifier),
          age: c.ageHours,
          n: c.baselineN ?? 0,
        }
      )}
    </span>
  );
};

const statesFor = (post: ResultPost) =>
  AGES.map((age) => cellState(post.publishDate, post.outcomes, age));

// Why a whole row has no numbers, or null when the cells speak for themselves.
const rowReason = (
  post: ResultPost,
  states: CellState[],
  t: (key: string, fallback: string) => string
) =>
  post.postedOutside
    ? t(
        'results_posted_outside',
        'Posted outside ViralGenHub — numbers not available'
      )
    : allMissed(states)
      ? t('results_before_tracking', 'Published before tracking began')
      : null;

// Stories have no text: "Story · 9 Dec" instead of an empty cell.
const postLabel = (
  post: ResultPost,
  t: (key: string, fallback: string) => string
) => {
  const text = plainText(post.content);
  if (!post.isStory) {
    return text;
  }
  const label = `${t('results_story', 'Story')} · ${shortDate(post.publishDate)}`;
  return text ? `${label} · ${text}` : label;
};

export const ResultsTable: FC<{ posts: ResultPost[] }> = ({ posts }) => {
  const t = useT();
  const headerClass = 'text-start font-[500] py-[8px] pe-[16px]';
  return (
    <>
      <table className="hidden w-full text-[14px] md:table">
        <thead>
          <tr>
            <th className={headerClass}>{t('results_col_post', 'Post')}</th>
            <th className={headerClass}>{t('results_col_channel', 'Channel')}</th>
            <th className={headerClass}>
              {t('results_col_published', 'Published')}
            </th>
            <th className={headerClass}>{t('results_col_1h', '1 h')}</th>
            <th className={headerClass}>{t('results_col_24h', '24 h')}</th>
            <th className={headerClass}>{t('results_col_72h', '72 h')}</th>
            <th className={headerClass}>{t('results_col_7d', '7 d')}</th>
            <th className={headerClass}>{t('results_col_vs', 'Compared with normal')}</th>
          </tr>
        </thead>
        <tbody>
          {posts.map((post) => {
            const states = statesFor(post);
            const reason = rowReason(post, states, t);
            return (
              <tr key={post.postId} className="border-t border-newTableBorder">
                <td className="max-w-[260px] truncate py-[10px] pe-[16px]">
                  {postLabel(post, t)}
                </td>
                <td className="pe-[16px]">
                  <div className="flex items-center gap-[6px]">
                    <PlatformIcon
                      identifier={post.channel.providerIdentifier}
                      size={20}
                    />
                    {channelLabel(
                      post.channel.name,
                      platformName(post.channel.providerIdentifier)
                    )}
                  </div>
                </td>
                <td className="pe-[16px]">
                  {shortDate(post.publishDate)}
                </td>
                {reason ? (
                  <td colSpan={5} className="text-textColor/70">
                    {reason}
                  </td>
                ) : (
                  <>
                    {AGES.map((age, i) => (
                      <td key={age} className="pe-[16px]">
                        <Cell post={post} state={states[i]} />
                      </td>
                    ))}
                    <td>
                      <Comparison post={post} />
                      {post.ownWin && (
                        <span className="ms-[8px] rounded-[4px] bg-forth px-[6px] py-[2px] text-[12px] text-white">
                          {t('results_win_badge', 'Own win')}
                        </span>
                      )}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-col gap-[12px] md:hidden">
        {posts.map((post) => {
          const states = statesFor(post);
          const reason = rowReason(post, states, t);
          return (
            <div
              key={post.postId}
              className="flex flex-col gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[12px]"
            >
              <div className="flex items-center gap-[8px]">
                <PlatformIcon
                  identifier={post.channel.providerIdentifier}
                  size={20}
                />
                <div className="line-clamp-2 text-[14px]">{postLabel(post, t)}</div>
              </div>
              {reason ? (
                <div className="text-[13px] text-textColor/70">{reason}</div>
              ) : (
                <div className="grid grid-cols-4 gap-[4px] text-[13px]">
                  {AGES.map((age, i) => (
                    <div key={age} className="flex flex-col">
                      <span className="text-textColor/60">{age === 168 ? '7 d' : `${age} h`}</span>
                      <Cell post={post} state={states[i]} />
                    </div>
                  ))}
                </div>
              )}
              <div className={clsx('flex items-center gap-[8px] text-[13px]')}>
                {!reason && <Comparison post={post} />}
                {!reason && post.ownWin && (
                  <span className="rounded-[4px] bg-forth px-[6px] py-[2px] text-[12px] text-white">
                    {t('results_win_badge', 'Own win')}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
};
