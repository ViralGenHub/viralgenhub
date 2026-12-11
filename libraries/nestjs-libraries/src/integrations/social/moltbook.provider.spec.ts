import 'reflect-metadata';
import { MoltbookProvider } from './moltbook.provider';
import { BadBody, RefreshToken } from '../social.abstract';

// No network: global fetch is replaced per test.
describe('MoltbookProvider', () => {
  const provider = new MoltbookProvider();
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => {
    fetchMock.mockRestore();
  });

  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status });
  const code = (apiKey = 'moltbook_abc123') =>
    Buffer.from(JSON.stringify({ apiKey })).toString('base64');
  const auth = () => provider.authenticate({ code: code(), codeVerifier: '' });
  const post = (message = 'Hello world\nsecond line', settings: any = {}) =>
    provider.post(
      'agent',
      'moltbook_abc123',
      [{ id: 'p1', message, settings } as any],
      {} as any
    );
  const comment = (last?: string) =>
    provider.comment(
      'agent',
      'post-9',
      last,
      'moltbook_abc123',
      [{ id: 'c1', message: 'Reply' } as any],
      {} as any
    );

  describe('authenticate', () => {
    it('validates via /agents/status then reads /agents/me', async () => {
      fetchMock
        .mockResolvedValueOnce(json({ status: 'claimed' }))
        .mockResolvedValueOnce(
          json({ success: true, agent: { name: 'vgh_agent', display_name: 'VGH' } })
        );

      await expect(auth()).resolves.toMatchObject({
        id: 'vgh_agent',
        username: 'vgh_agent',
        name: 'VGH',
        accessToken: 'moltbook_abc123',
      });
      expect(fetchMock.mock.calls[0][0]).toBe(
        'https://www.moltbook.com/api/v1/agents/status'
      );
      expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
        'Bearer moltbook_abc123'
      );
    });

    it('sends the key only to www.moltbook.com', async () => {
      fetchMock
        .mockResolvedValueOnce(json({ status: 'claimed' }))
        .mockResolvedValueOnce(json({ agent: { name: 'a' } }));
      await auth();
      for (const call of fetchMock.mock.calls) {
        expect(new URL(call[0]).host).toBe('www.moltbook.com');
      }
    });

    it('rejects an unclaimed agent with a clear message', async () => {
      fetchMock.mockResolvedValueOnce(json({ status: 'pending_claim' }));
      const result = await auth();
      expect(result).toContain('not been claimed');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('rejects a key Moltbook does not accept', async () => {
      fetchMock.mockResolvedValueOnce(
        json({ success: false, error: 'Invalid API key' }, 401)
      );
      await expect(auth()).resolves.toContain('did not accept');
    });

    it('reports a network failure without throwing', async () => {
      fetchMock.mockRejectedValueOnce(new Error('boom'));
      await expect(auth()).resolves.toContain('Could not reach Moltbook');
    });

    it('rejects garbage input', async () => {
      await expect(
        provider.authenticate({ code: 'not-base64-json', codeVerifier: '' })
      ).resolves.toBe('Invalid credentials');
    });
  });

  describe('post', () => {
    it('creates a text post with submolt_name, title from the first line', async () => {
      fetchMock.mockResolvedValueOnce(
        json({ success: true, post: { id: 'abc' } })
      );
      await expect(post()).resolves.toEqual([
        {
          id: 'p1',
          postId: 'abc',
          releaseURL: 'https://www.moltbook.com/post/abc',
          status: 'completed',
        },
      ]);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://www.moltbook.com/api/v1/posts');
      expect(JSON.parse(init.body)).toEqual({
        submolt_name: 'general',
        title: 'Hello world',
        content: 'Hello world\nsecond line',
        type: 'text',
      });
    });

    it('makes a link post when a link is set, with custom submolt and title', async () => {
      fetchMock.mockResolvedValueOnce(json({ success: true, data: { post: { id: 7 } } }));
      await post('Body', {
        submolt: 'm/builders',
        title: 'My title',
        url: 'https://viralgenhub.com',
      });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        submolt_name: 'builders',
        title: 'My title',
        content: 'Body',
        type: 'link',
        url: 'https://viralgenhub.com',
      });
    });

    it('surfaces the new-agent 2-hour post limit', async () => {
      fetchMock.mockResolvedValueOnce(
        json(
          {
            statusCode: 429,
            message: 'Slow down',
            retry_after_minutes: 87,
          },
          429
        )
      );
      const err = await post().catch((e) => e);
      expect(err).toBeInstanceOf(BadBody);
      expect(err.message).toContain('once every 2 hours');
      expect(err.message).toContain('87 minute');
      // no automatic retry: one request only
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('shows Moltbook error and hint for a rejected post', async () => {
      fetchMock.mockResolvedValueOnce(
        json(
          { success: false, error: 'Submolt not found', hint: 'List submolts first' },
          404
        )
      );
      const err = await post().catch((e) => e);
      expect(err).toBeInstanceOf(BadBody);
      expect(err.message).toBe('Submolt not found List submolts first');
    });

    it('asks for reconnection when the key is rejected', async () => {
      fetchMock.mockResolvedValueOnce(json({ success: false, error: 'bad key' }, 401));
      await expect(post()).rejects.toBeInstanceOf(RefreshToken);
    });

    it('does not report success when a verification challenge is pending', async () => {
      fetchMock.mockResolvedValueOnce(
        json({
          success: true,
          verification_required: true,
          verification: { verification_code: 'x', challenge_text: '1+1' },
        })
      );
      const err = await post().catch((e) => e);
      expect(err).toBeInstanceOf(BadBody);
      expect(err.message).toContain('verification challenge');
    });
  });

  describe('comment', () => {
    it('replies with parent_id when continuing a thread', async () => {
      fetchMock.mockResolvedValueOnce(
        json({ success: true, comment: { id: 'cm1' } })
      );
      await expect(comment('parent-1')).resolves.toMatchObject([
        { id: 'c1', postId: 'cm1', status: 'completed' },
      ]);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://www.moltbook.com/api/v1/posts/post-9/comments');
      expect(JSON.parse(init.body)).toEqual({
        content: 'Reply',
        parent_id: 'parent-1',
      });
    });

    it('surfaces the comment rate limit with daily allowance', async () => {
      fetchMock.mockResolvedValueOnce(
        json({ retry_after_seconds: 42, daily_remaining: 3 }, 429)
      );
      const err = await comment().catch((e) => e);
      expect(err).toBeInstanceOf(BadBody);
      expect(err.message).toContain('42 second');
      expect(err.message).toContain('3 comment(s) left today');
    });
  });
});
