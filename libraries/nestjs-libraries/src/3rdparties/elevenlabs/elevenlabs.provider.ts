import {
  ThirdParty,
  ThirdPartyAbstract,
} from '@gitroom/nestjs-libraries/3rdparties/thirdparty.interface';

const BASE_URL = 'https://api.elevenlabs.io';
// Characters per request. ElevenLabs enforces its own per-model limits too;
// this keeps a runaway paste from burning the user's quota in one click.
export const ELEVENLABS_MAX_CHARS = 5000;

@ThirdParty({
  identifier: 'elevenlabs',
  title: 'ElevenLabs',
  description:
    'Turn your post text into a natural voice-over (MP3) with your own ElevenLabs account.',
  position: 'media',
  fields: [],
})
export class ElevenlabsProvider extends ThirdPartyAbstract<{
  text: string;
  voice: string;
}> {
  async checkConnection(
    apiKey: string
  ): Promise<false | { name: string; username: string; id: string }> {
    const res = await fetch(`${BASE_URL}/v1/user`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'xi-api-key': apiKey,
      },
    });

    if (!res.ok) {
      return false;
    }

    const data = await res.json();
    const id = String(data?.user_id || apiKey.slice(-8));

    return {
      name: data?.first_name || 'ElevenLabs',
      username: id,
      id,
    };
  }

  async voices(apiKey: string) {
    const res = await fetch(`${BASE_URL}/v1/voices`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'xi-api-key': apiKey,
      },
    });

    if (!res.ok) {
      return [];
    }

    const { voices } = await res.json();

    return (voices || []).slice(0, 50).map((v: any) => ({
      voice_id: v.voice_id,
      name: v.name,
      category: v.category,
      preview_url: v.preview_url,
    }));
  }

  // Returns the audio as a data: URL. The shared upload step
  // (UploadFactory.uploadSimple) accepts data URLs, sniffs the real type
  // (audio/mpeg is on its allow-list) and stores it like any other media.
  async sendData(
    apiKey: string,
    data: { text: string; voice: string }
  ): Promise<string> {
    const text = (data?.text || '').trim();
    if (!text) {
      throw new Error('Text is required');
    }
    if (text.length > ELEVENLABS_MAX_CHARS) {
      throw new Error(`Text is too long (max ${ELEVENLABS_MAX_CHARS} characters)`);
    }
    if (!data?.voice || !/^[A-Za-z0-9]+$/.test(data.voice)) {
      throw new Error('A valid voice is required');
    }

    const res = await fetch(
      `${BASE_URL}/v1/text-to-speech/${data.voice}?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: {
          accept: 'audio/mpeg',
          'content-type': 'application/json',
          'xi-api-key': apiKey,
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`ElevenLabs could not generate the audio (${res.status})`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    return `data:audio/mpeg;base64,${buffer.toString('base64')}`;
  }
}
