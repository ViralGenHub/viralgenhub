import 'reflect-metadata';
// bcrypt's native binding is not what is under test
jest.mock('bcrypt', () => ({ hash: jest.fn(), compare: jest.fn() }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/third-party/third-party.service', () => ({
  ThirdPartyService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/openai/openai.service', () => ({
  OpenaiService: class {},
}));
import '../heygen/heygen.provider';
import '../reelfarm/reelfarm.provider';
import { ElevenlabsProvider } from './elevenlabs.provider';
import { ThirdPartyManager } from '../thirdparty.manager';

const respond = (status: number, body: any, bytes?: Buffer) => {
  const fn = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    arrayBuffer: async () => (bytes || Buffer.from('')).buffer.slice(
      (bytes || Buffer.from('')).byteOffset,
      (bytes || Buffer.from('')).byteOffset + (bytes || Buffer.from('')).byteLength
    ),
  });
  (global as any).fetch = fn;
  return fn;
};

describe('ElevenlabsProvider', () => {
  const realFetch = (global as any).fetch;
  afterEach(() => {
    (global as any).fetch = realFetch;
  });

  it('checks the key with GET /v1/user and the xi-api-key header', async () => {
    const f = respond(200, { user_id: 'u123', first_name: 'Ada' });
    const res = await new ElevenlabsProvider().checkConnection('KEY');
    expect(f.mock.calls[0][0]).toBe('https://api.elevenlabs.io/v1/user');
    expect(f.mock.calls[0][1].headers['xi-api-key']).toBe('KEY');
    expect(res).toEqual({ name: 'Ada', username: 'u123', id: 'u123' });
  });

  it('a bad key is not a connection', async () => {
    respond(401, {});
    expect(await new ElevenlabsProvider().checkConnection('BAD')).toBe(false);
  });

  it('lists voices without extra fields', async () => {
    respond(200, { voices: [{ voice_id: 'v1', name: 'Rachel', category: 'premade', labels: { x: 1 } }] });
    expect(await new ElevenlabsProvider().voices('KEY')).toEqual([
      { voice_id: 'v1', name: 'Rachel', category: 'premade', preview_url: undefined },
    ]);
  });

  it('text to speech returns an audio/mpeg data URL for the media flow', async () => {
    const f = respond(200, {}, Buffer.from('ID3-audio'));
    const url = await new ElevenlabsProvider().sendData('KEY', { text: 'Hello', voice: 'v1' });
    expect(f.mock.calls[0][0]).toContain('/v1/text-to-speech/v1?output_format=mp3_44100_128');
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ text: 'Hello' });
    expect(url).toBe(`data:audio/mpeg;base64,${Buffer.from('ID3-audio').toString('base64')}`);
  });

  it('rejects empty text, a bad voice id and an API failure', async () => {
    const p = new ElevenlabsProvider();
    await expect(p.sendData('K', { text: ' ', voice: 'v1' })).rejects.toThrow('Text is required');
    await expect(p.sendData('K', { text: 'hi', voice: '../x' })).rejects.toThrow('voice');
    respond(401, {});
    await expect(p.sendData('K', { text: 'hi', voice: 'v1' })).rejects.toThrow('401');
  });
});

describe('ThirdPartyManager catalogue', () => {
  const saved = process.env.HIDDEN_THIRD_PARTIES;
  afterEach(() => {
    if (saved === undefined) delete process.env.HIDDEN_THIRD_PARTIES;
    else process.env.HIDDEN_THIRD_PARTIES = saved;
  });

  it('shows heygen, reelfarm and elevenlabs by default', () => {
    delete process.env.HIDDEN_THIRD_PARTIES;
    const ids = new ThirdPartyManager({} as any, {} as any)
      .getAllThirdParties()
      .map((p) => p.identifier);
    expect(ids).toEqual(expect.arrayContaining(['heygen', 'reelfarm', 'elevenlabs']));
  });

  it('HIDDEN_THIRD_PARTIES still hides tools', () => {
    process.env.HIDDEN_THIRD_PARTIES = 'heygen, reelfarm';
    const ids = new ThirdPartyManager({} as any, {} as any)
      .getAllThirdParties()
      .map((p) => p.identifier);
    expect(ids).toEqual(['elevenlabs']);
  });
});
