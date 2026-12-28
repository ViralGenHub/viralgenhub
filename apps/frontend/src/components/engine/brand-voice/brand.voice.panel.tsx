'use client';

import { FC, useState } from 'react';
import useSWR from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useJsonRequest } from '@gitroom/frontend/components/engine/comments/use.comments';
import {
  LIMITS,
  OverLine,
  readForm,
} from '@gitroom/frontend/components/engine/brand-voice/brand.voice.form';

interface BrandVoice {
  voice: string;
  facts: string[];
  avoid: string[];
}

const area =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor p-[8px] text-[14px]';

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
  const t = useT();
  const request = useJsonRequest();
  const [message, setMessage] = useState('');
  const { data, error, isValidating, mutate } = useSWR<BrandVoice>(
    '/brand-voice',
    request,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
  if (error) {
    return (
      <div className="text-[13px] text-red-400">
        {t(
          'brand_voice_load_failed',
          'Your brand voice could not be loaded. Close this and try again.'
        )}
      </div>
    );
  }
  // never start from a cached copy that may be out of date
  if (!data || isValidating) {
    return null;
  }
  return (
    <>
      <Fields
        key={JSON.stringify(data)}
        saved={data}
        save={async (body) => {
          setMessage('');
          try {
            const saved = await request('/brand-voice', body);
            // the cache and the boxes both take what the server stored
            await mutate(saved, { revalidate: false });
            setMessage(t('brand_voice_saved', 'Saved.'));
          } catch (e) {
            setMessage((e as Error).message);
          }
        }}
      />
      {!!message && <div className="text-[13px]">{message}</div>}
    </>
  );
};

const Over: FC<{ over: OverLine[]; count: number; max: number }> = ({
  over,
  count,
  max,
}) => {
  const t = useT();
  return (
    <>
      {over.map((o) => (
        <span key={o.line} className="text-red-400">
          {t('brand_voice_line', 'Line')} {o.line}:{' '}
          {o.reason === 'long'
            ? `${o.length} ${t('brand_voice_chars_of', 'characters, limit')} ${max}`
            : `${t('brand_voice_too_many', 'too many lines, limit')} ${count}`}
        </span>
      ))}
    </>
  );
};

const Fields: FC<{
  saved: BrandVoice;
  save: (body: BrandVoice) => Promise<void>;
}> = ({ saved, save }) => {
  const t = useT();
  const [voice, setVoice] = useState(saved.voice);
  const [facts, setFacts] = useState(saved.facts.join('\n'));
  const [avoid, setAvoid] = useState(saved.avoid.join('\n'));
  const form = readForm(voice, facts, avoid);

  return (
    <div className="flex flex-col gap-[8px] rounded-[12px] border border-newTableBorder p-[16px] text-[13px]">
      <label className="flex flex-col gap-[4px]">
        {t('brand_voice_voice', 'How we sound')}
        <textarea
          className={`${area} min-h-[60px]`}
          value={voice}
          onChange={(e) => setVoice(e.target.value)}
        />
        <span className={form.voiceLength > LIMITS.voice ? 'text-red-400' : ''}>
          {form.voiceLength} / {LIMITS.voice}
        </span>
      </label>
      <label className="flex flex-col gap-[4px]">
        {t(
          'brand_voice_facts',
          'Facts, one per line (up to 30 lines of 200 characters). Used only in suggestions you approve, never in automatic replies.'
        )}
        <textarea
          className={`${area} min-h-[100px]`}
          value={facts}
          onChange={(e) => setFacts(e.target.value)}
        />
        <Over over={form.factsOver} count={LIMITS.facts} max={LIMITS.fact} />
      </label>
      <label className="flex flex-col gap-[4px]">
        {t(
          'brand_voice_avoid',
          'Topics to avoid, one per line (up to 20 lines of 80 characters)'
        )}
        <textarea
          className={`${area} min-h-[60px]`}
          value={avoid}
          onChange={(e) => setAvoid(e.target.value)}
        />
        <Over over={form.avoidOver} count={LIMITS.avoid} max={LIMITS.topic} />
      </label>
      {!form.ok && (
        <div className="text-red-400">
          {t(
            'brand_voice_over',
            'Shorten what is marked in red. Nothing is saved until it all fits.'
          )}
        </div>
      )}
      <button
        className="self-start h-[32px] px-[12px] rounded-[8px] border border-newTableBorder disabled:opacity-50"
        disabled={!form.ok}
        onClick={() => save(form.body)}
      >
        {t('brand_voice_save', 'Save')}
      </button>
    </div>
  );
};
