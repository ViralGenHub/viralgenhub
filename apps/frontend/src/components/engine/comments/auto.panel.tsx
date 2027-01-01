'use client';

import { FC, useState } from 'react';
import useSWR from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useJsonRequest } from '@gitroom/frontend/components/engine/comments/use.comments';
import {
  ChannelTag,
  usePlatformMessage,
} from '@gitroom/frontend/components/engine/comments/channel.tag';

interface AutoStatus {
  serverEnabled: boolean;
  channels: {
    id: string;
    name: string;
    providerIdentifier: string;
    autoEnabled: boolean;
    hitMode: boolean;
    stoppedReason: string | null;
  }[];
  log: {
    id: string;
    integrationId: string;
    mode: string;
    kind: string;
    status: string;
    text: string | null;
    error: string | null;
    createdAt: string;
  }[];
}

export const AutoPanel: FC = () => {
  const t = useT();
  const request = useJsonRequest();
  const [message, setMessage] = useState('');
  const platformMessage = usePlatformMessage();
  const { data, mutate } = useSWR<AutoStatus>('/comments/auto', request, {
    revalidateOnFocus: false,
  });
  if (!data) {
    return null;
  }
  const channelOf = (id: string) => data.channels.find((c) => c.id === id);
  const post = async (path: string, body: object) => {
    setMessage('');
    try {
      await request(path, body);
    } catch (e) {
      setMessage((e as Error).message);
    }
    await mutate();
  };
  return (
    <details className="rounded-[12px] border border-newTableBorder p-[16px]">
      <summary className="cursor-pointer text-[15px]">
        {t('comments_auto_title', 'Automatic replies and sent log')}
      </summary>
      <div className="flex flex-col gap-[10px] mt-[10px] text-[14px]">
        <div className="text-textItemBlur">
          {data.serverEnabled
            ? t(
                'comments_auto_about',
                'Only simple English questions your post answers, and thanks. At most 6 an hour and 30 a day for each channel, and 12 ever under one post.'
              )
            : t('comments_auto_server_off', 'Automatic replies are switched off on this server. Nothing is sent.')}
        </div>
        {data.channels.map((c) => (
          <div key={c.id} className="flex flex-wrap gap-[12px] items-center">
            <span className="min-w-[160px]">
              <ChannelTag channel={c} />
            </span>
            <label className="flex gap-[6px]">
              <input
                type="checkbox"
                checked={c.autoEnabled}
                onChange={(e) =>
                  post('/comments/auto', { integrationId: c.id, enabled: e.target.checked, hitMode: c.hitMode })
                }
              />
              {t('comments_auto_on', 'Automatic')}
            </label>
            <label className="flex gap-[6px]">
              <input
                type="checkbox"
                checked={c.hitMode}
                disabled={!c.autoEnabled}
                onChange={(e) =>
                  post('/comments/auto', { integrationId: c.id, enabled: c.autoEnabled, hitMode: e.target.checked })
                }
              />
              {t('comments_auto_hit_limit', 'Hit mode (raises the limit for one post from 12 to the channel’s daily limit of 30)')}
            </label>
            {c.stoppedReason && (
              <span className="text-red-400">
                {t('comments_auto_stopped', 'Stopped')}:{' '}
                {platformMessage(c.providerIdentifier, c.stoppedReason)}
              </span>
            )}
          </div>
        ))}
        <div>
          <button
            className="h-[32px] px-[12px] rounded-[8px] border border-newTableBorder"
            onClick={() => post('/comments/auto/off', {})}
          >
            {t('comments_auto_all_off', 'Turn all off')}
          </button>
        </div>
        {!!message && <div className="text-red-400">{message}</div>}
        {data.log.map((l) => (
          <div key={l.id} className="text-[12px] text-textItemBlur break-words">
            {!!channelOf(l.integrationId) && (
              <>
                <ChannelTag channel={channelOf(l.integrationId)!} />
                {' · '}
              </>
            )}
            {new Date(l.createdAt).toLocaleString()} · {l.mode} · {l.kind} · {l.status}
            {l.text ? ` · ${l.text}` : ''}
            {l.error
              ? ` · ${platformMessage(
                  channelOf(l.integrationId)?.providerIdentifier || '',
                  l.error
                )}`
              : ''}
          </div>
        ))}
      </div>
    </details>
  );
};
