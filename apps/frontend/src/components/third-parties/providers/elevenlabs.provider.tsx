import { thirdPartyWrapper } from '@gitroom/frontend/components/third-parties/third-party.wrapper';
import {
  useThirdPartyFunction,
  useThirdPartyFunctionSWR,
  useThirdPartySubmit,
} from '@gitroom/frontend/components/third-parties/third-party.function';
import { useThirdParty } from '@gitroom/frontend/components/third-parties/third-party.media';
import { Textarea } from '@gitroom/react/form/textarea';
import { Button } from '@gitroom/react/form/button';
import { Select } from '@gitroom/react/form/select';
import { FC, useCallback, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';

const ElevenlabsProviderComponent: FC = () => {
  const t = useT();
  const thirdParty = useThirdParty();
  const { data: voices, isLoading } = useThirdPartyFunctionSWR(
    'LOAD_ONCE',
    'voices'
  );
  const send = useThirdPartySubmit();
  const [voice, setVoice] = useState('');
  const [text, setText] = useState(
    () => thirdParty.data?.map((p) => p.content).join('\n') || ''
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = useCallback(async () => {
    setError('');
    if (!voice) {
      setError(t('elevenlabs_voice_required', 'Pick a voice first'));
      return;
    }
    if (text.trim().length < 2) {
      setError(t('elevenlabs_text_required', 'Enter the text to speak'));
      return;
    }
    setLoading(true);
    try {
      const media = await send({ voice, text });
      if (!media || media.statusCode || !media.id) {
        setError(
          t(
            'elevenlabs_failed',
            'ElevenLabs could not make the audio. Check your key, quota and the text length.'
          )
        );
        return;
      }
      thirdParty.onChange(media);
      thirdParty.close();
    } finally {
      setLoading(false);
    }
  }, [voice, text, thirdParty, send]);

  return (
    <div className="w-full flex flex-col gap-[12px]">
      {loading && (
        <div className="fixed left-0 top-0 w-full h-screen bg-black/90 z-50 flex flex-col justify-center items-center text-center text-2xl">
          {t('elevenlabs_generating', 'Generating your audio...')}
          <LoadingComponent width={150} height={150} />
        </div>
      )}
      {isLoading ? (
        <LoadingComponent />
      ) : (
        <Select
          label={t('elevenlabs_voice', 'Voice')}
          name="elevenlabs-voice"
          disableForm
          value={voice}
          onChange={(e: any) => setVoice(e.target.value)}
        >
          <option value="">{t('select_voice', '--SELECT--')}</option>
          {(Array.isArray(voices) ? voices : []).map((v: any) => (
            <option key={v.voice_id} value={v.voice_id}>
              {v.name}
              {v.category ? ` (${v.category})` : ''}
            </option>
          ))}
        </Select>
      )}
      <Textarea
        label={t('elevenlabs_text', 'Text to speak')}
        name="elevenlabs-text"
        disableForm
        value={text}
        onChange={(e: any) => setText(e.target.value)}
      />
      {!!error && <div className="text-red-400 text-[12px]">{error}</div>}
      <Button onClick={submit} loading={loading}>
        {t('elevenlabs_generate', 'Generate audio and insert')}
      </Button>
    </div>
  );
};

export default thirdPartyWrapper('elevenlabs', ElevenlabsProviderComponent);
