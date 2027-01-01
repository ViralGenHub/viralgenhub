// bcrypt's native binding is not what is under test
jest.mock('bcrypt', () => ({ hashSync: jest.fn(), compareSync: jest.fn() }));

import { RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { WhopProvider } from './whop.provider';

// No network: global fetch is replaced per test.
describe('WhopProvider token renewal', () => {
  const provider = new WhopProvider();
  let fetchMock: jest.SpyInstance;

  const answer = (status: number, body: object) =>
    new Response(JSON.stringify(body), { status });

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => {
    fetchMock.mockRestore();
  });

  it.each([
    ['companies', () => provider.companies('old', {}, 'id')],
    ['experiences', () => provider.experiences('old', { id: 'biz_1' }, 'id')],
  ])('%s asks for a new token on a 401', async (_name, call) => {
    fetchMock.mockResolvedValue(answer(401, { error: 'token expired' }));
    await expect(call()).rejects.toBeInstanceOf(RefreshToken);
  });

  it('reads a 401 as an expired token even when the body says otherwise', async () => {
    fetchMock.mockResolvedValue(answer(401, { error: 'invalid_request' }));
    await expect(provider.companies('old', {}, 'id')).rejects.toBeInstanceOf(
      RefreshToken
    );
  });

  it('still answers an empty list for other failures', async () => {
    fetchMock.mockResolvedValue(answer(404, { error: 'not_found' }));
    await expect(provider.companies('ok', {}, 'id')).resolves.toEqual([]);
  });

  // a post scheduled hours ahead runs with a token that has expired: the
  // workflow renews it on this error type and publishes again
  it('fails a publish with an expired token as refresh_token', async () => {
    fetchMock.mockResolvedValue(answer(401, { error: 'token expired' }));
    await expect(
      provider.post(
        'id',
        'old',
        [{ id: 'p', message: 'hi', settings: { experience: 'exp_1' } } as any],
        {} as any
      )
    ).rejects.toMatchObject({ type: 'refresh_token' });
  });

  it('renews with the stored refresh token and keeps it if none comes back', async () => {
    fetchMock
      .mockResolvedValueOnce(
        answer(200, { access_token: 'new', expires_in: 3600 })
      )
      .mockResolvedValueOnce(answer(200, { sub: 'user_1', name: 'A' }));
    const renewed = await provider.refreshToken('stored');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'stored',
    });
    expect(renewed).toMatchObject({
      accessToken: 'new',
      refreshToken: 'stored',
    });
  });
});
