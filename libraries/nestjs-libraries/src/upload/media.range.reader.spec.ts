import 'reflect-metadata';
import {
  __setMediaReaderTestHooks,
  MediaRangeError,
  readMediaRange,
  readMediaSize,
  r2DirectKey,
} from './media.range.reader';
import { YoutubeProvider } from '../integrations/social/youtube.provider';
import { SocialAbstract } from '../integrations/social.abstract';

// A fake store holding one large object. `cdn` mimics Cloudflare in front of
// R2: objects over its 512 MB cache limit are NOT range-served and answer 200
// with the whole body (the failure seen on the 570 MB film). `r2` is the S3
// API, which always honours Range.
const SIZE = 600 * 1024 * 1024;
const byteAt = (i: number) => i % 251;
const slice = (start: number, end: number) => {
  const b = Buffer.alloc(end - start + 1);
  for (let i = 0; i < b.length; i++) b[i] = byteAt(start + i);
  return b;
};

const URL_PUBLIC = 'https://media.example.com/film.mp4';
const env = {
  STORAGE_PROVIDER: 'cloudflare',
  CLOUDFLARE_BUCKET_URL: 'https://media.example.com/',
  CLOUDFLARE_BUCKETNAME: 'bucket',
  CLOUDFLARE_ACCESS_KEY: 'k',
  CLOUDFLARE_SECRET_ACCESS_KEY: 's',
  CLOUDFLARE_ACCOUNT_ID: 'acct',
} as Record<string, string>;

const rangeOf = (init: any) => {
  const h = init?.headers?.Range as string;
  const m = /bytes=(\d+)-(\d+)/.exec(h);
  return [Number(m![1]), Number(m![2])] as const;
};

describe('media range reader', () => {
  let fetchMock: jest.SpyInstance;
  const sleeps: number[] = [];
  let s3Send: jest.Mock;

  beforeEach(() => {
    sleeps.length = 0;
    s3Send = jest.fn();
    __setMediaReaderTestHooks({
      client: { send: s3Send } as any,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => {
    fetchMock.mockRestore();
    __setMediaReaderTestHooks({ client: undefined });
  });

  const s3Ok = (start: number, end: number, total = SIZE) => ({
    $metadata: { httpStatusCode: 206 },
    ContentRange: `bytes ${start}-${end}/${total}`,
    Body: { transformToByteArray: async () => slice(start, end) },
  });

  describe('public URL path', () => {
    const publicEnv = { ...env, STORAGE_PROVIDER: 'local' };

    it('accepts a correct 206', async () => {
      fetchMock.mockImplementation(async (_u: any, init: any) => {
        const [s, e] = rangeOf(init);
        return new Response(slice(s, e), {
          status: 206,
          headers: { 'content-range': `bytes ${s}-${e}/${SIZE}` },
        });
      });
      const buf = await readMediaRange(URL_PUBLIC, 100, 199, {
        total: SIZE,
        env: publicEnv,
      });
      expect(buf.equals(slice(100, 199))).toBe(true);
    });

    it('REPRODUCTION: a CDN that answers 200 for a big object is refused with an actionable message, not retried', async () => {
      fetchMock.mockImplementation(
        async () =>
          new Response('x', { status: 200, headers: { 'content-length': String(SIZE) } })
      );
      const err: MediaRangeError = await readMediaRange(URL_PUBLIC, 0, 8388607, {
        total: SIZE,
        env: publicEnv,
      }).catch((e) => e);
      expect(err).toBeInstanceOf(MediaRangeError);
      expect(err.retryable).toBe(false);
      expect(err.status).toBe(200);
      expect(err.message).toContain('HTTP 200');
      expect(err.message).toContain('600.0 MB');
      expect(err.message).toContain('bytes 0-8388607');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('retries a 206 with the wrong Content-Range, then succeeds', async () => {
      let n = 0;
      fetchMock.mockImplementation(async (_u: any, init: any) => {
        const [s, e] = rangeOf(init);
        n++;
        if (n === 1) {
          return new Response(slice(0, e - s), {
            status: 206,
            headers: { 'content-range': `bytes 0-${e - s}/${SIZE}` },
          });
        }
        return new Response(slice(s, e), {
          status: 206,
          headers: { 'content-range': `bytes ${s}-${e}/${SIZE}` },
        });
      });
      const buf = await readMediaRange(URL_PUBLIC, 1000, 1999, { env: publicEnv });
      expect(buf.equals(slice(1000, 1999))).toBe(true);
      expect(n).toBe(2);
      expect(sleeps).toEqual([500]);
    });

    it('retries a short read (body cut short)', async () => {
      let n = 0;
      fetchMock.mockImplementation(async (_u: any, init: any) => {
        const [s, e] = rangeOf(init);
        n++;
        const body = n === 1 ? slice(s, e - 10) : slice(s, e);
        return new Response(body, {
          status: 206,
          headers: { 'content-range': `bytes ${s}-${e}/${SIZE}` },
        });
      });
      const buf = await readMediaRange(URL_PUBLIC, 0, 999, { env: publicEnv });
      expect(buf.length).toBe(1000);
      expect(n).toBe(2);
    });

    it('treats 416 as permanent and names the status', async () => {
      fetchMock.mockImplementation(async () => new Response('', { status: 416 }));
      const err: MediaRangeError = await readMediaRange(URL_PUBLIC, 5, 10, {
        env: publicEnv,
      }).catch((e) => e);
      expect(err.retryable).toBe(false);
      expect(err.message).toContain('416');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('retries 503 with backoff and gives up after 4 attempts', async () => {
      fetchMock.mockImplementation(async () => new Response('', { status: 503 }));
      const err: MediaRangeError = await readMediaRange(URL_PUBLIC, 0, 9, {
        env: publicEnv,
      }).catch((e) => e);
      expect(err.retryable).toBe(true);
      expect(err.message).toContain('HTTP 503');
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(sleeps).toEqual([500, 1000, 2000]);
    });

    it('refuses a 206 whose total differs from the size we started with', async () => {
      fetchMock.mockImplementation(async (_u: any, init: any) => {
        const [s, e] = rangeOf(init);
        return new Response(slice(s, e), {
          status: 206,
          headers: { 'content-range': `bytes ${s}-${e}/${SIZE + 5}` },
        });
      });
      const err: MediaRangeError = await readMediaRange(URL_PUBLIC, 0, 9, {
        total: SIZE,
        env: publicEnv,
      }).catch((e) => e);
      expect(err.message).toContain('changed size');
    });
  });

  describe('R2 direct path', () => {
    it('knows which URLs are in our bucket', () => {
      expect(r2DirectKey('https://media.example.com/a/b.mp4?x=1', env)).toBe('a/b.mp4');
      expect(r2DirectKey('https://other.com/a.mp4', env)).toBeUndefined();
      expect(r2DirectKey(URL_PUBLIC, { ...env, STORAGE_PROVIDER: 'local' })).toBeUndefined();
    });

    it('reads a 600 MB file chunk by chunk from R2 and never touches the CDN', async () => {
      s3Send.mockImplementation(async (cmd: any) => {
        const m = /bytes=(\d+)-(\d+)/.exec(cmd.input.Range);
        expect(cmd.input.Key).toBe('film.mp4');
        return s3Ok(Number(m![1]), Number(m![2]));
      });
      const start = SIZE - 8 * 1024 * 1024;
      const buf = await readMediaRange(URL_PUBLIC, start, SIZE - 1, { total: SIZE, env });
      expect(buf.length).toBe(8 * 1024 * 1024);
      expect(buf[0]).toBe(byteAt(start));
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('retries a short R2 read, then succeeds', async () => {
      let n = 0;
      s3Send.mockImplementation(async (cmd: any) => {
        const m = /bytes=(\d+)-(\d+)/.exec(cmd.input.Range);
        const s = Number(m![1]);
        const e = Number(m![2]);
        n++;
        return n === 1
          ? {
              ContentRange: `bytes ${s}-${e}/${SIZE}`,
              Body: { transformToByteArray: async () => slice(s, e - 1) },
            }
          : s3Ok(s, e);
      });
      const buf = await readMediaRange(URL_PUBLIC, 0, 99, { env });
      expect(buf.length).toBe(100);
      expect(n).toBe(2);
    });

    it('falls back to the public URL when R2 keeps failing with 500', async () => {
      s3Send.mockRejectedValue(Object.assign(new Error('boom'), { $metadata: { httpStatusCode: 500 } }));
      fetchMock.mockImplementation(async (_u: any, init: any) => {
        const [s, e] = rangeOf(init);
        return new Response(slice(s, e), {
          status: 206,
          headers: { 'content-range': `bytes ${s}-${e}/${SIZE}` },
        });
      });
      const buf = await readMediaRange(URL_PUBLIC, 0, 49, { env });
      expect(buf.length).toBe(50);
      expect(s3Send).toHaveBeenCalledTimes(4);
    });

    it('does not fall back on 404 (the file is gone)', async () => {
      s3Send.mockRejectedValue(Object.assign(new Error('x'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } }));
      const err: MediaRangeError = await readMediaRange(URL_PUBLIC, 0, 9, { env }).catch((e) => e);
      expect(err.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reports 416 from R2 as a smaller-than-expected file', async () => {
      s3Send.mockRejectedValue(Object.assign(new Error('x'), { name: 'InvalidRange', $metadata: { httpStatusCode: 416 } }));
      const err: MediaRangeError = await readMediaRange(URL_PUBLIC, SIZE, SIZE + 9, { total: SIZE, env }).catch((e) => e);
      expect(err.message).toContain('416');
      expect(err.message).toContain('600.0 MB');
    });

    it('sizes the file with HeadObject', async () => {
      s3Send.mockResolvedValue({ ContentLength: SIZE });
      expect(await readMediaSize(URL_PUBLIC, env)).toBe(SIZE);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('public HEAD size', () => {
    it('names the status when there is no usable content-length', async () => {
      fetchMock.mockImplementation(async () => new Response(null, { status: 403 }));
      await expect(
        readMediaSize('https://other.com/x.mp4', { ...env, STORAGE_PROVIDER: 'local' })
      ).rejects.toThrow('HEAD HTTP 403');
    });
  });
});

describe('YouTube chunk planning', () => {
  const MB = 1024 * 1024;
  it('uses 8 MB chunks, a multiple of 256 KB, ending at the last byte', () => {
    expect(YoutubeProvider.youtubeChunkEnd(0, 600 * MB)).toBe(8 * MB - 1);
    expect(YoutubeProvider.youtubeChunkEnd(600 * MB - 3 * MB, 600 * MB)).toBe(600 * MB - 1);
  });
  it('keeps the chunk LENGTH aligned after Google commits an unaligned offset', () => {
    const from = 5 * MB + 12345;
    const end = YoutubeProvider.youtubeChunkEnd(from, 600 * MB);
    expect((end - from + 1) % (256 * 1024)).toBe(0);
    expect(end - from + 1).toBeLessThanOrEqual(8 * MB);
  });
  it('honours YOUTUBE_CHUNK_MB, clamped and aligned', () => {
    process.env.YOUTUBE_CHUNK_MB = '16.1';
    try {
      const len = YoutubeProvider.youtubeChunkEnd(0, 900 * MB) + 1;
      expect(len % (256 * 1024)).toBe(0);
      expect(len).toBeGreaterThanOrEqual(16 * MB);
      process.env.YOUTUBE_CHUNK_MB = '999';
      expect(YoutubeProvider.youtubeChunkEnd(0, 900 * MB) + 1).toBe(64 * MB);
    } finally {
      delete process.env.YOUTUBE_CHUNK_MB;
    }
  });
});

describe('shared media reads for the other providers (SocialAbstract)', () => {
  class P extends SocialAbstract {
    identifier = 'test';
    chunk = (p: string, s: number, e: number) => this.mediaChunk(p, s, e, 'test');
  }
  const env0 = { ...process.env };
  afterEach(() => {
    process.env = { ...env0 };
    jest.restoreAllMocks();
  });

  it('turns a CDN 200 into a BadBody that names the status and the range', async () => {
    process.env.STORAGE_PROVIDER = 'local';
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response('x', { status: 200, headers: { 'content-length': '629145600' } }) as any
    );
    await expect(new P().chunk('https://cdn.other.com/f.mp4', 0, 1048575)).rejects.toThrow(
      /HTTP 200.*bytes 0-1048575/s
    );
  });

  it('reads chunks from R2 directly for our own bucket URLs', async () => {
    Object.assign(process.env, env);
    const send = jest.fn().mockResolvedValue({
      ContentRange: 'bytes 10-19/1000',
      Body: { transformToByteArray: async () => slice(10, 19) },
    });
    __setMediaReaderTestHooks({ client: { send } as any });
    const fetchSpy = jest.spyOn(global, 'fetch');
    const buf = await new P().chunk(URL_PUBLIC, 10, 19);
    expect(buf.length).toBe(10);
    expect(fetchSpy).not.toHaveBeenCalled();
    __setMediaReaderTestHooks({ client: undefined });
  });
});

describe('YouTube finalizePost and TikTok chunks on a big R2 file', () => {
  const env0 = { ...process.env };
  afterEach(() => {
    process.env = { ...env0 };
    jest.restoreAllMocks();
    __setMediaReaderTestHooks({ client: undefined });
  });

  it('uploads a 20 MB film to YouTube in aligned chunks read from R2, never the CDN', async () => {
    Object.assign(process.env, env);
    const total = 20 * 1024 * 1024;
    const ranges: string[] = [];
    __setMediaReaderTestHooks({
      client: {
        send: jest.fn(async (cmd: any) => {
          ranges.push(cmd.input.Range);
          const m = /bytes=(\d+)-(\d+)/.exec(cmd.input.Range)!;
          const s = Number(m[1]);
          const e = Number(m[2]);
          return {
            ContentRange: `bytes ${s}-${e}/${total}`,
            Body: { transformToByteArray: async () => Buffer.alloc(e - s + 1, 1) },
          };
        }),
      } as any,
    });
    const puts: string[] = [];
    jest.spyOn(global, 'fetch').mockImplementation((async (url: any, init: any) => {
      expect(String(url)).toContain('upload.google.test');
      const cr = init.headers['Content-Range'];
      puts.push(cr);
      if (cr.startsWith('bytes */')) {
        return new Response(null, { status: 308 });
      }
      expect(Number(init.headers['Content-Length'])).toBe((init.body as Buffer).length);
      const end = Number(/-(\d+)\//.exec(cr)![1]);
      return end === total - 1
        ? new Response(JSON.stringify({ id: 'vid1' }), { status: 200 })
        : new Response(null, { status: 308, headers: { range: `bytes=0-${end}` } });
    }) as any);

    const provider = new YoutubeProvider();
    const res = await provider.finalizePost(
      'tok',
      { uploadUri: 'https://upload.google.test/s', videoSize: total, path: URL_PUBLIC, uploadedBytes: 0, thumbnail: '' },
      {} as any
    );
    expect(res.status).toBe('completed');
    expect(ranges).toEqual([
      `bytes=0-${8 * 1024 * 1024 - 1}`,
      `bytes=${8 * 1024 * 1024}-${16 * 1024 * 1024 - 1}`,
      `bytes=${16 * 1024 * 1024}-${total - 1}`,
    ]);
    expect(puts).toHaveLength(4); // probe + 3 chunks
  });

  it('fails a YouTube post with the real reason when storage will not do ranges', async () => {
    Object.assign(process.env, { ...env, STORAGE_PROVIDER: 'local' });
    jest.spyOn(global, 'fetch').mockImplementation((async (url: any, init: any) => {
      if (String(url).includes('upload.google.test')) {
        return new Response(null, { status: 308 });
      }
      return new Response('x', { status: 200, headers: { 'content-length': '629145600' } });
    }) as any);
    await expect(
      new YoutubeProvider().finalizePost(
        'tok',
        { uploadUri: 'https://upload.google.test/s', videoSize: 629145600, path: 'https://cdn.other.com/f.mp4', uploadedBytes: 0, thumbnail: '' },
        {} as any
      )
    ).rejects.toThrow(/HTTP 200.*600\.0 MB|600\.0 MB.*HTTP 200/s);
  });

  it('TikTok chunk reads come from R2 and are length-checked', async () => {
    Object.assign(process.env, env);
    __setMediaReaderTestHooks({
      client: {
        send: jest.fn(async () => ({
          ContentRange: 'bytes 0-9/100',
          Body: { transformToByteArray: async () => Buffer.alloc(10) },
        })),
      } as any,
    });
    const { TiktokProvider } = require('../integrations/social/tiktok.provider');
    const buf = await (new TiktokProvider() as any).tiktokChunkStream(URL_PUBLIC, 0, 9, 100);
    expect(buf.length).toBe(10);
  });
});
