// Reads a [start, end] byte range (or the size) of a stored media file for the
// providers that upload in chunks (YouTube, TikTok, X, LinkedIn, ...).
//
// Why this exists (11 Dec 2026): a 570 MB film on R2 failed twice on YouTube
// with "The media storage did not return the requested byte range". The old
// code re-fetched every chunk from the PUBLIC media URL (Cloudflare edge in
// front of R2) with a Range header and accepted only HTTP 206. Cloudflare does
// not cache objects over its cache limit (512 MB on Free/Pro/Business) and, for
// such objects, a Range request through the edge can come back as a plain 200
// with the whole body (or with a different range). Small files are cached, so
// ranges worked and the bug stayed hidden.
//
// Order of preference:
//   1. Our own R2 bucket (STORAGE_PROVIDER=cloudflare and the URL is under
//      CLOUDFLARE_BUCKET_URL): S3 GetObject with a Range through the R2 S3 API.
//      That talks to R2 directly, never through the CDN cache, and answers
//      exactly the bytes asked for.
//   2. Any other URL: a Range GET that is VALIDATED (status 206, Content-Range
//      matches, byte count matches) and retried with backoff.
// Every failure names the file size, the byte range and the HTTP status.
import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import {
  r2BucketUrl,
  r2Endpoint,
  r2ForcePathStyle,
  r2KeyFromUrl,
} from '@gitroom/nestjs-libraries/upload/r2.config';

export const MEDIA_READ_TIMEOUT_MS = 120_000;
const MAX_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 500;

export class MediaRangeError extends Error {
  constructor(
    message: string,
    // true when trying again later could work (5xx, short read, stall)
    public readonly retryable: boolean,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'MediaRangeError';
  }
}

type Env = Record<string, string | undefined>;

let testClient: S3Client | undefined;
let cachedClient: S3Client | undefined;
let sleepImpl = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// tests only
export const __setMediaReaderTestHooks = (hooks: {
  client?: S3Client | undefined;
  sleep?: (ms: number) => Promise<void>;
}) => {
  testClient = hooks.client;
  cachedClient = undefined;
  if (hooks.sleep) {
    sleepImpl = hooks.sleep;
  }
};

const r2Client = (env: Env = process.env): S3Client => {
  if (testClient) {
    return testClient;
  }
  if (!cachedClient) {
    cachedClient = new S3Client({
      endpoint: r2Endpoint(env),
      forcePathStyle: r2ForcePathStyle(env),
      region: env.CLOUDFLARE_REGION || 'auto',
      credentials: {
        accessKeyId: env.CLOUDFLARE_ACCESS_KEY!,
        secretAccessKey: env.CLOUDFLARE_SECRET_ACCESS_KEY!,
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      // a ranged body is a slice: there is no whole-object checksum to match
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return cachedClient;
};

// The object key when this URL is a file in OUR R2 bucket and we can read it
// with the bucket credentials; undefined for everything else.
export const r2DirectKey = (url: string, env: Env = process.env) => {
  if (
    env.STORAGE_PROVIDER !== 'cloudflare' ||
    !env.CLOUDFLARE_BUCKETNAME ||
    !env.CLOUDFLARE_ACCESS_KEY ||
    !env.CLOUDFLARE_SECRET_ACCESS_KEY
  ) {
    return undefined;
  }
  const base = r2BucketUrl(env);
  if (!base || !(url || '').startsWith(base + '/')) {
    return undefined;
  }
  return r2KeyFromUrl(url, env);
};

const strip = (url: string) => (url || '').split(/[?#]/)[0];
const mb = (n?: number) =>
  n === undefined ? 'unknown size' : `${(n / 1048576).toFixed(1)} MB`;

const describe = (
  url: string,
  start: number,
  end: number,
  total?: number
) => `file ${strip(url)} (${mb(total)}), bytes ${start}-${end}`;

const parseContentRange = (value: string | null | undefined) => {
  const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec((value || '').trim());
  return m
    ? { start: Number(m[1]), end: Number(m[2]), total: m[3] === '*' ? undefined : Number(m[3]) }
    : undefined;
};

// One validated read, no retry. Throws MediaRangeError.
export const readRangeOnce = async (
  url: string,
  start: number,
  end: number,
  opts: { total?: number; env?: Env; direct?: boolean } = {}
): Promise<Buffer> => {
  const env = opts.env || process.env;
  const key = opts.direct === false ? undefined : r2DirectKey(url, env);
  const want = end - start + 1;
  let total = opts.total;

  if (key) {
    let out: any;
    try {
      out = await r2Client(env).send(
        new GetObjectCommand({
          Bucket: env.CLOUDFLARE_BUCKETNAME,
          Key: key,
          Range: `bytes=${start}-${end}`,
        }),
        { abortSignal: AbortSignal.timeout(MEDIA_READ_TIMEOUT_MS) } as any
      );
    } catch (err: any) {
      const status = err?.$metadata?.httpStatusCode as number | undefined;
      const name = err?.name || 'error';
      if (status === 416 || name === 'InvalidRange') {
        throw new MediaRangeError(
          `Storage refused the range (HTTP 416) for ${describe(url, start, end, total)}: the stored file is smaller than expected, please upload it again`,
          false,
          416
        );
      }
      if (status === 404 || name === 'NoSuchKey') {
        throw new MediaRangeError(
          `Storage has no file ${key} (HTTP 404), it may have been deleted`,
          false,
          404
        );
      }
      throw new MediaRangeError(
        `Storage read failed (${status ? `HTTP ${status}` : name}) for ${describe(url, start, end, total)}`,
        !status || status === 429 || status >= 500 || status === 408,
        status
      );
    }

    const cr = parseContentRange(out.ContentRange);
    if (cr) {
      total = cr.total ?? total;
      if (cr.start !== start || cr.end > end) {
        throw new MediaRangeError(
          `Storage answered bytes ${cr.start}-${cr.end} instead of ${start}-${end} for file ${strip(url)} (${mb(total)})`,
          true,
          out.$metadata?.httpStatusCode
        );
      }
    }
    let buf: Buffer;
    try {
      buf = Buffer.from(await out.Body.transformToByteArray());
    } catch (err: any) {
      throw new MediaRangeError(
        `Storage read stalled or was cut for ${describe(url, start, end, total)}: ${err?.message || err}`,
        true
      );
    }
    // the last chunk may be shorter than asked when `end` is past the file
    const expected = cr ? cr.end - cr.start + 1 : want;
    if (buf.length !== expected) {
      throw new MediaRangeError(
        `Storage returned ${buf.length} bytes instead of ${expected} for ${describe(url, start, end, total)}`,
        true,
        out.$metadata?.httpStatusCode
      );
    }
    return buf;
  }

  // Public URL (or local-less remote): validated ranged GET.
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Range: `bytes=${start}-${end}`, 'accept-encoding': 'identity' },
      dispatcher: getSsrfSafeDispatcher(),
      signal: AbortSignal.timeout(MEDIA_READ_TIMEOUT_MS),
    } as any);
  } catch (err: any) {
    throw new MediaRangeError(
      `Could not reach the media storage for ${describe(url, start, end, total)}: ${err?.cause?.code || err?.name || err?.message}`,
      true
    );
  }

  const status = response.status;
  if (status === 416) {
    await response.body?.cancel().catch(() => undefined);
    throw new MediaRangeError(
      `Media storage answered HTTP 416 (range not satisfiable) for ${describe(url, start, end, total)}`,
      false,
      416
    );
  }
  if (status !== 206) {
    // 200 = the server ignored Range and is sending the whole file. Never read
    // it: buffering would load the whole file and upload corrupted chunks.
    const len = Number(response.headers.get('content-length'));
    await response.body?.cancel().catch(() => undefined);
    throw new MediaRangeError(
      status === 200
        ? `Media storage ignored the byte range (HTTP 200 with the whole file${Number.isFinite(len) && len > 0 ? `, ${mb(len)}` : ''}) for ${describe(url, start, end, opts.total ?? (len || undefined))}. Large files served through a CDN cache can do this`
        : `Media storage answered HTTP ${status} for ${describe(url, start, end, total)}`,
      status === 429 || status >= 500 || status === 408,
      status
    );
  }

  const cr = parseContentRange(response.headers.get('content-range'));
  if (!cr) {
    await response.body?.cancel().catch(() => undefined);
    throw new MediaRangeError(
      `Media storage answered HTTP 206 without a usable Content-Range for ${describe(url, start, end, total)}`,
      true,
      206
    );
  }
  total = cr.total ?? total;
  if (cr.start !== start || cr.end > end) {
    await response.body?.cancel().catch(() => undefined);
    throw new MediaRangeError(
      `Media storage answered bytes ${cr.start}-${cr.end} instead of ${start}-${end} for file ${strip(url)} (${mb(total)})`,
      true,
      206
    );
  }
  if (opts.total !== undefined && cr.total !== undefined && cr.total !== opts.total) {
    await response.body?.cancel().catch(() => undefined);
    throw new MediaRangeError(
      `The media file changed size during upload (${mb(opts.total)} before, ${mb(cr.total)} now): ${strip(url)}`,
      false,
      206
    );
  }

  let buf: Buffer;
  try {
    buf = Buffer.from(await response.arrayBuffer());
  } catch (err: any) {
    throw new MediaRangeError(
      `Media storage read stalled or was cut for ${describe(url, start, end, total)}: ${err?.message || err}`,
      true
    );
  }
  const expected = cr.end - cr.start + 1;
  if (buf.length !== expected) {
    throw new MediaRangeError(
      `Media storage returned ${buf.length} bytes instead of ${expected} for ${describe(url, start, end, total)}`,
      true,
      206
    );
  }
  return buf;
};

// Validated range read with retry and backoff. Order: R2 directly (when the
// URL is in our bucket), then, only if that fails for good, the public URL.
export const readMediaRange = async (
  url: string,
  start: number,
  end: number,
  opts: { total?: number; env?: Env } = {}
): Promise<Buffer> => {
  const env = opts.env || process.env;
  const hasDirect = !!r2DirectKey(url, env);
  const routes = hasDirect ? [true, false] : [false];
  let last: MediaRangeError | undefined;

  for (const direct of routes) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        return await readRangeOnce(url, start, end, {
          total: opts.total,
          env,
          direct,
        });
      } catch (err: any) {
        if (!(err instanceof MediaRangeError)) {
          throw err;
        }
        last = err;
        if (!err.retryable) {
          break;
        }
        // a server that ignores Range (200) will keep doing so: do not wait
        if (err.status === 200) {
          break;
        }
        if (attempt < MAX_ATTEMPTS - 1) {
          await sleepImpl(BACKOFF_BASE_MS * 2 ** attempt);
        }
      }
    }
    // 404/416 on the direct route mean the object itself is wrong: the public
    // URL cannot do better
    if (last && (last.status === 404 || last.status === 416)) {
      break;
    }
  }
  throw last!;
};

// Size of the stored file: HeadObject for our bucket, else a validated HEAD.
export const readMediaSize = async (
  url: string,
  env: Env = process.env
): Promise<number> => {
  const key = r2DirectKey(url, env);
  if (key) {
    try {
      const head = await r2Client(env).send(
        new HeadObjectCommand({ Bucket: env.CLOUDFLARE_BUCKETNAME, Key: key })
      );
      const n = Number(head.ContentLength);
      if (Number.isFinite(n) && n > 0) {
        return n;
      }
    } catch {
      // fall through to the public HEAD
    }
  }

  let lastStatus: number | undefined;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const head = await fetch(url, {
        method: 'HEAD',
        headers: { 'accept-encoding': 'identity' },
        dispatcher: getSsrfSafeDispatcher(),
        signal: AbortSignal.timeout(MEDIA_READ_TIMEOUT_MS),
      } as any);
      lastStatus = head.status;
      const n = Number(head.headers.get('content-length'));
      // a failed HEAD can still carry the content-length of the error body
      if (head.ok && Number.isFinite(n) && n > 0) {
        return n;
      }
      if (head.status < 500 && head.status !== 429) {
        break;
      }
    } catch {
      lastStatus = undefined;
    }
    if (attempt < MAX_ATTEMPTS - 1) {
      await sleepImpl(BACKOFF_BASE_MS * 2 ** attempt);
    }
  }
  throw new MediaRangeError(
    `Could not determine the size of ${strip(url)} (HEAD ${lastStatus ? `HTTP ${lastStatus}` : 'failed'}, no content-length)`,
    false,
    lastStatus
  );
};

// The whole file as a Node stream, straight from R2 (our own bucket only). Used
// by providers that upload the full body (Discord, Reddit, Whop, ...), so a big
// file is not pulled back through the CDN cache.
export const streamMediaDirect = async (
  url: string,
  env: Env = process.env
): Promise<import('stream').Readable | undefined> => {
  const key = r2DirectKey(url, env);
  if (!key) {
    return undefined;
  }
  try {
    const out: any = await r2Client(env).send(
      new GetObjectCommand({ Bucket: env.CLOUDFLARE_BUCKETNAME, Key: key })
    );
    return out.Body as import('stream').Readable;
  } catch (err: any) {
    const status = err?.$metadata?.httpStatusCode as number | undefined;
    throw new MediaRangeError(
      `Storage read failed (${status ? `HTTP ${status}` : err?.name || 'error'}) for ${strip(url)}`,
      !status || status >= 500,
      status
    );
  }
};
