'use client';

import { FC } from 'react';
import dayjs from 'dayjs';
import clsx from 'clsx';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  OutcomeCell,
  ResultPost,
} from '@gitroom/frontend/components/engine/results/use.results';

const AGES = [1, 24, 72, 168];

const compact = (n: number) =>
  n >= 1000000
    ? `${(n / 1000000).toFixed(1)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(1)}K`
      : String(n);

const useDueIn = () => {
  const t = useT();
  return (publishDate: string, ageHours: number) => {
    const hours = Math.max(
      1,
      Math.ceil(dayjs(publishDate).add(ageHours, 'hour').diff(dayjs(), 'hour', true))
    );
    return t('results_not_due', 'Due in {{time}}', {
      time: hours >= 48 ? `${Math.ceil(hours / 24)} d` : `${hours} h`,
    });
  };
};

const Cell: FC<{ post: ResultPost; age: number }> = ({ post, age }) => {
  const t = useT();
  const dueIn = useDueIn();
  const cell: OutcomeCell | undefined = post.outcomes.find(
    (o) => o.ageHours === age
  );
  if (!cell) {
    const due = dayjs(post.publishDate).add(age, 'hour').isAfter(dayjs());
    return (
      <span title={due ? dueIn(post.publishDate, age) : undefined}>-</span>
    );
  }
  if (cell.status === 'MISSED') {
    return (
      <span title={t('results_missed', 'Not collected: the window passed')}>
        -
      </span>
    );
  }
  if (cell.status !== 'OK') {
    return <span title={cell.reason || undefined}>-</span>;
  }
  const value = cell.metric === 'likes' ? cell.likes : cell.views;
  const unit =
    cell.metric === 'likes'
      ? t('results_unit_likes', 'likes')
      : t('results_unit_views', 'views');
  return (
    <span title={unit}>
      {value === null ? '-' : compact(value)}
      {cell.metric === 'likes' ? ' l' : ''}
    </span>
  );
};

const Comparison: FC<{ post: ResultPost }> = ({ post }) => {
  const t = useT();
  const c = post.comparison;
  if (!c) {
    return <span>-</span>;
  }
  if (c.ratio === null) {
    return (
      <span>
        {t('results_ratio_thin', 'Not enough history (n={{n}})', {
          n: c.baselineN ?? 0,
        })}
      </span>
    );
  }
  return (
    <span>
      {t('results_ratio', '{{x}}x your {{platform}} median (n={{n}})', {
        x: c.ratio,
        platform: post.channel.name,
        n: c.baselineN ?? 0,
      })}
    </span>
  );
};

// The reason replaces the cells when no age has numbers and at least one row
// says why (for example a platform that gives no per-post numbers).
const noNumbersReason = (post: ResultPost) =>
  post.outcomes.length > 0 &&
  post.outcomes.every((o) => o.status === 'NO_NUMBERS')
    ? post.outcomes[0].reason
    : null;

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
            const reason = noNumbersReason(post);
            return (
              <tr key={post.postId} className="border-t border-newTableBorder">
                <td className="max-w-[260px] truncate py-[10px] pe-[16px]">
                  {post.content}
                </td>
                <td className="pe-[16px]">
                  <div className="flex items-center gap-[6px]">
                    <PlatformIcon
                      identifier={post.channel.providerIdentifier}
                      size={20}
                    />
                    {post.channel.name}
                  </div>
                </td>
                <td className="pe-[16px]">
                  {dayjs(post.publishDate).format('DD MMM')}
                </td>
                {reason ? (
                  <td colSpan={5} className="text-textColor/70">
                    {reason}
                  </td>
                ) : (
                  <>
                    {AGES.map((age) => (
                      <td key={age} className="pe-[16px]">
                        <Cell post={post} age={age} />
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
          const reason = noNumbersReason(post);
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
                <div className="line-clamp-2 text-[14px]">{post.content}</div>
              </div>
              {reason ? (
                <div className="text-[13px] text-textColor/70">{reason}</div>
              ) : (
                <div className="grid grid-cols-4 gap-[4px] text-[13px]">
                  {AGES.map((age) => (
                    <div key={age} className="flex flex-col">
                      <span className="text-textColor/60">{age === 168 ? '7 d' : `${age} h`}</span>
                      <Cell post={post} age={age} />
                    </div>
                  ))}
                </div>
              )}
              <div className={clsx('flex items-center gap-[8px] text-[13px]')}>
                <Comparison post={post} />
                {post.ownWin && (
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
