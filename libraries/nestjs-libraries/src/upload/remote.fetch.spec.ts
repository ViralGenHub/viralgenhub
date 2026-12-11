import { BadRequestException } from '@nestjs/common';
import { fetchRemoteMedia } from './remote.fetch';

const ok = (body = 'x', headers: Record<string, string> = {}) =>
  new Response(body, {
    status: 200,
    headers: { 'content-type': 'video/mp4', ...headers },
  });
const redirect = (to: string, status = 302) =>
  new Response(null, { status, headers: { location: to } });

// real hosts are never resolved: the URL guard is injected
const publicOnly = async (u: unknown) =>
  typeof u === 'string' && u.startsWith('https://cdn.example.com/');

describe('fetchRemoteMedia', () => {
  it('returns a plain 200 media response', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(ok('abc', { 'content-type': 'video/mp4' }));
    const res = await fetchRemoteMedia('https://cdn.example.com/a.mp4', { fetchImpl, isSafeUrl: publicOnly });
    expect(res.status).toBe(200);
    expect(fetchImpl.mock.calls[0][1].redirect).toBe('manual');
    expect(fetchImpl.mock.calls[0][1].dispatcher).toBeDefined();
  });

  it('refuses an unsafe first URL without fetching', async () => {
    const fetchImpl = jest.fn();
    await expect(
      fetchRemoteMedia('https://169.254.169.254/latest/a.png', { fetchImpl, isSafeUrl: publicOnly })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('follows a redirect to another public URL', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(redirect('/b.mp4'))
      .mockResolvedValueOnce(ok());
    await fetchRemoteMedia('https://cdn.example.com/a.mp4', { fetchImpl, isSafeUrl: publicOnly });
    expect(fetchImpl.mock.calls[1][0]).toBe('https://cdn.example.com/b.mp4');
  });

  it('refuses a redirect to a private or metadata address', async () => {
    for (const target of [
      'https://169.254.169.254/latest/meta-data',
      'https://127.0.0.1/a.png',
      'http://cdn.example.com/a.png',
    ]) {
      const fetchImpl = jest.fn().mockResolvedValueOnce(redirect(target)).mockResolvedValue(ok());
      await expect(
        fetchRemoteMedia('https://cdn.example.com/a.png', { fetchImpl, isSafeUrl: publicOnly })
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it('stops after the redirect limit', async () => {
    const fetchImpl = jest.fn().mockImplementation(async () => redirect('https://cdn.example.com/loop.png'));
    await expect(
      fetchRemoteMedia('https://cdn.example.com/a.png', { fetchImpl, isSafeUrl: publicOnly, maxRedirects: 3 })
    ).rejects.toThrow('Too many redirects.');
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('refuses a redirect with no Location', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response(null, { status: 302 }));
    await expect(
      fetchRemoteMedia('https://cdn.example.com/a.png', { fetchImpl, isSafeUrl: publicOnly })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses error statuses and HTML/JSON bodies', async () => {
    await expect(
      fetchRemoteMedia('https://cdn.example.com/a.png', {
        fetchImpl: jest.fn().mockResolvedValue(new Response('no', { status: 404 })),
        isSafeUrl: publicOnly,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      fetchRemoteMedia('https://cdn.example.com/a.png', {
        fetchImpl: jest.fn().mockResolvedValue(ok('<html>', { 'content-type': 'text/html; charset=utf-8' })),
        isSafeUrl: publicOnly,
      })
    ).rejects.toThrow('Unsupported file type.');
  });

  it('maps a network failure (including the SSRF connector block) to a 400', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new Error('Blocked IP'));
    await expect(
      fetchRemoteMedia('https://cdn.example.com/a.png', { fetchImpl, isSafeUrl: publicOnly })
    ).rejects.toThrow('Failed to fetch URL');
  });

  it('passes an abort signal so a stalled download times out', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(ok());
    await fetchRemoteMedia('https://cdn.example.com/a.png', { fetchImpl, isSafeUrl: publicOnly, timeoutMs: 5000 });
    expect(fetchImpl.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
