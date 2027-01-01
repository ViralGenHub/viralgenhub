// bcrypt's native binding is not what is under test
jest.mock('bcrypt', () => ({ hashSync: jest.fn(), compareSync: jest.fn() }));
// the provider pauses before sending
jest.mock('@gitroom/helpers/utils/timer', () => ({
  timer: jest.fn().mockResolvedValue(undefined),
}));

import { TwitchProvider } from './twitch.provider';

// No network: global fetch is replaced per test.
describe('TwitchProvider chat messages', () => {
  const provider = new TwitchProvider();
  let fetchMock: jest.SpyInstance;
  const post = [{ id: 'p', message: 'hello', settings: {} } as any];
  const answer = (data: object) =>
    new Response(JSON.stringify({ data: [data] }), { status: 200 });

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('reports a sent message as posted', async () => {
    fetchMock.mockResolvedValue(answer({ message_id: 'm1', is_sent: true }));
    await expect(
      provider.post('1', 't', post, { profile: 'me' } as any)
    ).resolves.toMatchObject([{ postId: 'm1', status: 'posted' }]);
  });

  it.each([
    [
      'post',
      () => provider.post('1', 't', post, {} as any),
    ],
    [
      'reply',
      () => provider.comment('1', 'm1', undefined, 't', post, {} as any),
    ],
  ])('fails a dropped %s with Twitch’s reason', async (_name, send) => {
    fetchMock.mockResolvedValue(
      answer({
        message_id: '',
        is_sent: false,
        drop_reason: { code: 'msg_rejected', message: 'Held by AutoMod.' },
      })
    );
    await expect(send()).rejects.toMatchObject({
      type: 'bad_body',
      message: 'Twitch did not send the message: Held by AutoMod.',
    });
  });
});
