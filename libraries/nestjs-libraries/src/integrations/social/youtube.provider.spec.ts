import 'reflect-metadata';
import { YoutubeProvider } from './youtube.provider';

// No network: the provider's fetch and media-size lookup are replaced per test.
describe('YoutubeProvider.postPending, status sent to YouTube', () => {
  const sessionBody = async (settings: object) => {
    const provider = new YoutubeProvider();
    jest.spyOn(provider as any, 'youtubeMediaSize').mockResolvedValue(1234);
    const fetchMock = jest.spyOn(provider as any, 'fetch').mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { location: 'https://upload.example/session' },
      })
    );
    await provider.postPending(
      'id',
      'token',
      [
        {
          id: 'post-1',
          message: 'Description',
          media: [{ path: '/uploads/video.mp4' }],
          settings: {
            title: 'A title',
            type: 'public',
            selfDeclaredMadeForKids: 'no',
            ...settings,
          },
        } as any,
      ],
      {} as any
    );
    return JSON.parse((fetchMock.mock.calls[0][1] as any).body);
  };

  it('discloses altered or synthetic content when ticked', async () => {
    const body = await sessionBody({ containsSyntheticMedia: true });
    expect(body.status).toEqual({
      privacyStatus: 'public',
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: true,
    });
  });

  it('sends false when not ticked or not set', async () => {
    expect(
      (await sessionBody({ containsSyntheticMedia: false })).status
        .containsSyntheticMedia
    ).toBe(false);
    expect((await sessionBody({})).status.containsSyntheticMedia).toBe(false);
  });
});

describe('YoutubeProvider.comment (first comment)', () => {
  const post = (message: string) => [{ id: 'c-1', message, media: [], settings: {} } as any];
  const ok = (id: string) =>
    new Response(JSON.stringify({ id }), { status: 200 });

  it('posts the second value item as a top-level comment on the video', async () => {
    const provider = new YoutubeProvider();
    const fetchMock = jest.spyOn(provider as any, 'fetch').mockResolvedValue(ok('Ugx1'));
    const res = await provider.comment('chan', 'vid123', undefined, 'tok', post('Source: NASA'), {} as any);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe('https://www.googleapis.com/youtube/v3/commentThreads?part=snippet');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body)).toEqual({
      snippet: { videoId: 'vid123', topLevelComment: { snippet: { textOriginal: 'Source: NASA' } } },
    });
    expect(res[0]).toMatchObject({ id: 'c-1', postId: 'Ugx1', status: 'completed' });
  });

  it('replies to the previous comment for a third item', async () => {
    const provider = new YoutubeProvider();
    const fetchMock = jest.spyOn(provider as any, 'fetch').mockResolvedValue(ok('Ugx2'));
    await provider.comment('chan', 'vid123', 'Ugx1', 'tok', post('More'), {} as any);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe('https://www.googleapis.com/youtube/v3/comments?part=snippet');
    expect(JSON.parse(init.body)).toEqual({ snippet: { parentId: 'Ugx1', textOriginal: 'More' } });
  });

  it('refuses an empty comment without calling YouTube', async () => {
    const provider = new YoutubeProvider();
    const fetchMock = jest.spyOn(provider as any, 'fetch');
    await expect(
      provider.comment('chan', 'vid123', undefined, 'tok', post('   '), {} as any)
    ).rejects.toThrow('empty');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tells the user to reconnect when the token lacks the comment scope', async () => {
    const provider = new YoutubeProvider();
    const { BadBody } = jest.requireActual('../social.abstract');
    jest.spyOn(provider as any, 'fetch').mockRejectedValue(
      new BadBody('youtube', '{"error":{"errors":[{"reason":"insufficientPermissions"}]}}', '{}', '')
    );
    await expect(
      provider.comment('chan', 'vid123', undefined, 'tok', post('hi'), {} as any)
    ).rejects.toThrow(/reconnect the YouTube channel/);
  });

  it('only asks for the comment scope when YOUTUBE_FIRST_COMMENT is on', () => {
    const scope = 'https://www.googleapis.com/auth/youtube.force-ssl';
    delete process.env.YOUTUBE_FIRST_COMMENT;
    expect(new YoutubeProvider().scopes).not.toContain(scope);
    process.env.YOUTUBE_FIRST_COMMENT = 'true';
    expect(new YoutubeProvider().scopes).toContain(scope);
    delete process.env.YOUTUBE_FIRST_COMMENT;
  });
});
