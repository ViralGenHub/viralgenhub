'use client';

import { FC, useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

interface Report {
  measuredPosts: number;
  untagged: number;
  ideas: {
    tag: string;
    posts: number;
    median: number | null;
    best: number | null;
    verdict: 'proven' | 'below' | 'too_few';
  }[];
  mix: {
    slots: number;
    proven: number;
    variations: number;
    fresh: number;
    provenIdeas: string[];
    newIdeas: string[];
  } | null;
  slotsFrom: 'booked' | 'recent';
  tags: { id: string; name: string; color: string }[];
  recent: { postId: string; content: string; publishDate: string; tagIds: string[] }[];
}

export const AudienceFitPanel: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const load = useCallback(async (path: string) => {
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error('Could not load audience fit');
    }
    return (await response.json()) as Report;
  }, []);
  const { data, mutate } = useSWR('/results/audience-fit', load, {
    revalidateOnFocus: false,
  });
  if (!data) {
    return null;
  }
  const toggle = async (postId: string, current: string[], tagId: string) => {
    await fetch(`/results/audience-fit/${postId}/tags`, {
      method: 'POST',
      body: JSON.stringify({
        tagIds: current.includes(tagId)
          ? current.filter((id) => id !== tagId)
          : [...current, tagId],
      }),
    });
    await mutate();
  };
  const verdict = {
    proven: t('fit_proven', 'proven'),
    below: t('fit_below', 'below your middle'),
    too_few: t('fit_too_few', 'too few posts to judge'),
  };
  return (
    <details className="rounded-[12px] border border-newTableBorder p-[16px]">
      <summary className="cursor-pointer text-[16px]">{t('fit_title', 'Audience fit')}</summary>
      <div className="flex flex-col gap-[8px] mt-[10px] text-[14px]">
        <div className="text-textItemBlur">
          {t(
            'fit_about',
            'Each post’s result at 48 hours against that channel’s own middle result. A tag is judged from 5 posts up. Nothing is moved for you.'
          )}{' '}
          {t('fit_counted', '{{count}} posts measured, {{untagged}} without a tag.', {
            count: data.measuredPosts,
            untagged: data.untagged,
          })}
        </div>
        {data.ideas.map((idea) => (
          <div key={idea.tag} className="flex flex-wrap gap-[12px]">
            <span className="min-w-[160px]">{idea.tag}</span>
            <span>{t('fit_posts', '{{count}} posts', { count: idea.posts })}</span>
            {idea.median !== null && <span>{idea.median}×</span>}
            <span className="text-textItemBlur">{verdict[idea.verdict]}</span>
          </div>
        ))}
        {data.mix && (
          <div className="rounded-[8px] bg-newBgColor p-[10px]">
            {t(
              'fit_mix',
              'Suggested for the next two weeks ({{slots}} posts): {{proven}} proven, {{variations}} variations of proven, {{fresh}} new.',
              data.mix
            )}
            <div className="text-textItemBlur">
              {t('fit_mix_proven', 'Proven')}: {data.mix.provenIdeas.join(', ')}
              {data.mix.newIdeas.length
                ? ` · ${t('fit_mix_new', 'Still to try')}: ${data.mix.newIdeas.join(', ')}`
                : ''}
            </div>
          </div>
        )}
        {!!data.tags.length && (
          <details>
            <summary className="cursor-pointer">{t('fit_tag_posts', 'Tag recent posts')}</summary>
            {data.recent.map((post) => (
              <div key={post.postId} className="flex flex-wrap gap-[8px] py-[4px]">
                <span className="truncate max-w-[320px]">{post.content}</span>
                {data.tags.map((tag) => (
                  <button
                    key={tag.id}
                    className={
                      'px-[8px] rounded-[8px] border border-newTableBorder text-[12px] ' +
                      (post.tagIds.includes(tag.id) ? 'bg-btnPrimary text-white' : '')
                    }
                    onClick={() => toggle(post.postId, post.tagIds, tag.id)}
                  >
                    {tag.name}
                  </button>
                ))}
              </div>
            ))}
          </details>
        )}
      </div>
    </details>
  );
};
