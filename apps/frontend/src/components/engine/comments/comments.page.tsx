'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import {
  useCommentChannels,
  useInbox,
  useJsonRequest,
} from '@gitroom/frontend/components/engine/comments/use.comments';
import { BrandVoicePanel } from '@gitroom/frontend/components/engine/brand-voice/brand.voice.panel';
import { SpendLine } from '@gitroom/frontend/components/engine/comments/spend.line';
import { AutoPanel } from '@gitroom/frontend/components/engine/comments/auto.panel';
import { ThreadCard } from '@gitroom/frontend/components/engine/comments/thread.card';
import {
  ChannelTag,
  usePlatformMessage,
} from '@gitroom/frontend/components/engine/comments/channel.tag';
import { channelLabel } from '@gitroom/frontend/components/engine/comments/comments.view';

const CATEGORIES = [
  'question',
  'thanks',
  'criticism',
  'sensitive',
  'spam',
  'other',
];
const field =
  'h-[36px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] text-[14px]';

export const CommentsPage: FC = () => {
  const user = useUser();
  // the server enforces the plan; this only avoids drawing an empty screen
  if (!user?.engineUi?.comments) {
    return null;
  }
  return <Inbox />;
};

const Inbox: FC = () => {
  const t = useT();
  const canAuto = !!useUser()?.engineUi?.commentAuto;
  const request = useJsonRequest();
  const [integrationId, setIntegrationId] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    // unset when our own server failed, not one channel's platform
    channel?: { name: string; providerIdentifier: string };
    text: string;
  } | null>(null);
  const platformMessage = usePlatformMessage();
  const { data: channels } = useCommentChannels();
  const { data, isLoading, mutate } = useInbox(integrationId, category);

  const sync = async () => {
    setBusy(true);
    setMessage(null);
    try {
      for (const channel of channels || []) {
        if (integrationId && channel.id !== integrationId) {
          continue;
        }
        const res = await request('/comments/sync', {
          integrationId: channel.id,
        });
        if (res.reason === 'platform_error' || res.warning) {
          setMessage({
            channel,
            text: platformMessage(
              channel.providerIdentifier,
              res.message || res.warning
            ),
          });
        }
      }
      await mutate();
    } catch (e) {
      setMessage({ text: (e as Error).message });
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex gap-[8px] flex-wrap items-center">
        <select
          className={field}
          value={integrationId}
          onChange={(e) => setIntegrationId(e.target.value)}
        >
          <option value="">{t('comments_all_channels', 'All channels')}</option>
          {(channels || []).map((c) => (
            <option key={c.id} value={c.id}>
              {channelLabel(c)}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">{t('comments_all_kinds', 'All kinds')}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`comments_cat_${c}`, c)}
            </option>
          ))}
        </select>
        <button className={field} disabled={busy} onClick={sync}>
          {busy
            ? t('comments_checking', 'Checking…')
            : t('comments_check', 'Check for new comments')}
        </button>
      </div>
      <div className="text-[13px] text-textItemBlur">
        {t(
          'comments_scope',
          'Shows comments from the last 30 days, and only on posts sent from ViralGenHub in the last 90 days.'
        )}
      </div>
      {!!channels?.length && (
        <ul className="flex flex-wrap gap-[12px] text-[13px]">
          {channels.map((c) => (
            <li key={c.id}>
              <ChannelTag channel={c} />
            </li>
          ))}
        </ul>
      )}
      {!!message && (
        <div className="text-[13px] text-red-400 flex flex-wrap items-center gap-[6px]">
          {!!message.channel && <ChannelTag channel={message.channel} />}
          <span>{message.text}</span>
        </div>
      )}
      <SpendLine />
      <BrandVoicePanel />
      {canAuto && <AutoPanel />}
      {isLoading && <LoadingComponent />}
      {data && !data.threads.length && (
        <div className="text-textColor/70">
          {t(
            'comments_empty_sent',
            'No comments from the last 30 days on posts sent from ViralGenHub. Comments on posts made elsewhere are not shown here.'
          )}
        </div>
      )}
      {data?.threads.map((thread) => (
        <ThreadCard
          key={`${thread.channel.id}:${thread.threadId}`}
          thread={thread}
          refresh={mutate}
        />
      ))}
    </div>
  );
};
