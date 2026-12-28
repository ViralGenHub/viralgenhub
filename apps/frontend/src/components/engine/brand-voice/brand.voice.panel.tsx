'use client';

import { FC, useState } from 'react';
import useSWR from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useJsonRequest } from '@gitroom/frontend/components/engine/comments/use.comments';

interface BrandVoice {
  voice: string;
  facts: string[];
  avoid: string[];
}

const area =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor p-[8px] text-[14px]';
const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

// Voice, facts and topics to avoid for this workspace. Only an owner or admin
// sees the form; the server checks that too.
export const BrandVoicePanel: FC = () => {
  const t = useT();
  const role = useUser()?.role;
  const [open, setOpen] = useState(false);
  if (role !== 'ADMIN' && role !== 'SUPERADMIN') {
    return null;
  }
  return (
    <div className="flex flex-col gap-[8px]">
      <button
        className="self-start text-[13px] underline"
        onClick={() => setOpen(!open)}
      >
        {t('brand_voice_title', 'Brand voice and facts')}
      </button>
      {open && <Form />}
    </div>
  );
};

const Form: FC = () => {
  const request = useJsonRequest();
  const { data } = useSWR<BrandVoice>('/brand-voice', request, {
    revalidateOnFocus: false,
  });
  return data ? <Fields saved={data} /> : null;
};

const Fields: FC<{ saved: BrandVoice }> = ({ saved }) => {
  const t = useT();
  const request = useJsonRequest();
  const [voice, setVoice] = useState(saved.voice);
  const [facts, setFacts] = useState(saved.facts.join('\n'));
  const [avoid, setAvoid] = useState(saved.avoid.join('\n'));
  const [message, setMessage] = useState('');

  const save = async () => {
    setMessage('');
    try {
      await request('/brand-voice', {
        voice: voice.slice(0, 600),
        facts: lines(facts).slice(0, 30).map((l) => l.slice(0, 200)),
        avoid: lines(avoid).slice(0, 20).map((l) => l.slice(0, 80)),
      });
      setMessage(t('brand_voice_saved', 'Saved.'));
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-[8px] rounded-[12px] border border-newTableBorder p-[16px] text-[13px]">
      <label className="flex flex-col gap-[4px]">
        {t('brand_voice_voice', 'How we sound (up to 600 characters)')}
        <textarea
          className={`${area} min-h-[60px]`}
          maxLength={600}
          value={voice}
          onChange={(e) => setVoice(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-[4px]">
        {t(
          'brand_voice_facts',
          'Facts replies may state, one per line (up to 30). Automatic replies can post them, so keep them true and current.'
        )}
        <textarea
          className={`${area} min-h-[100px]`}
          value={facts}
          onChange={(e) => setFacts(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-[4px]">
        {t('brand_voice_avoid', 'Topics to avoid, one per line (up to 20)')}
        <textarea
          className={`${area} min-h-[60px]`}
          value={avoid}
          onChange={(e) => setAvoid(e.target.value)}
        />
      </label>
      <button
        className="self-start h-[32px] px-[12px] rounded-[8px] border border-newTableBorder"
        onClick={save}
      >
        {t('brand_voice_save', 'Save')}
      </button>
      {!!message && <div>{message}</div>}
    </div>
  );
};
