'use client';

import { FC } from 'react';
import dayjs from 'dayjs';
import clsx from 'clsx';
import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  compactNumber,
  emptyCellText,
  shortDate,
} from '@gitroom/frontend/components/engine/results/results.format';
import {
  OutcomeCell,
  ResultPost,
} from '@gitroom/frontend/components/engine/results/use.results';

const AGES = [1, 24, 72, 168];

const compact = (n: number) => compactNumber(n);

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
    return (
      <span className="text-textColor/70">
        {t('results_not_measured', 'Not measured yet')}
      </span>
    );
  }
  if (c.ratio === null) {
    return (
      <span>
        {t('results_ratio_thin_at', 'Not enough history at {{age}} h (n={{n}})', {
          age: c.ageHours,
          n: c.baselineN ?? 0,
        })}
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
          platform: post.channel.name,
          age: c.ageHours,
          n: c.baselineN ?? 0,
        }
      )}
    </span>
  );
};

// The reason replaces the cells when no age has numbers and at least one row
// says why (for example a platform that gives no per-post numbers).
// A post with no usable number at any age shows one line instead of dashes:
// the stored reason, else "Not measured yet" (passed in as the fallback).
const noNumbersReason = (post: ResultPost, fallback: string) =>
  post.outcomes.every((o) => o.status !== 'OK')
    ? emptyCellText(
        post.outcomes.find((o) => o.reason)?.reason,
        fallback
      )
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
            const reason = noNumbersReason(post, t('results_not_measured', 'Not measured yet'));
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
                  {shortDate(post.publishDate)}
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
          const reason = noNumbersReason(post, t('results_not_measured', 'Not measured yet'));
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
