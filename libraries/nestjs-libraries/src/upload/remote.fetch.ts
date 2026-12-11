import { BadRequestException } from '@nestjs/common';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { isSafePublicHttpsUrl } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';

export const MAX_REMOTE_REDIRECTS = 3;
// Whole fetch, body included: a 1 GB film must finish inside this
export const REMOTE_FETCH_TIMEOUT_MS = 15 * 60 * 1000;

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

// Content types that are never media. The real type is sniffed from the bytes
// afterwards; this only turns an obvious HTML/JSON error page into an early,
// clear refusal instead of a download.
function isObviouslyNotMedia(contentType: string | null): boolean {
  if (!contentType) return false;
  const type = contentType.split(';')[0].trim().toLowerCase();
  return (
    type.startsWith('text/') ||
    type === 'application/json' ||
    type === 'application/xml' ||
    type === 'application/xhtml+xml'
  );
}

type FetchLike = (url: string, init: any) => Promise<globalThis.Response>;

// Fetches a user-supplied URL for the media library. Every hop (the first URL
// and each redirect target) must be a public HTTPS URL, redirects are followed
// by hand and capped, and the connection itself is DNS-pinned and peer-checked
// by `ssrfSafeDispatcher`, so a DNS rebind after the check cannot reach an
// internal address either.
export async function fetchRemoteMedia(
  url: string,
  options: {
    fetchImpl?: FetchLike;
    maxRedirects?: number;
    timeoutMs?: number;
    isSafeUrl?: (value: unknown) => Promise<boolean>;
  } = {}
): Promise<globalThis.Response> {
  const doFetch: FetchLike = options.fetchImpl ?? (fetch as FetchLike);
  const maxRedirects = options.maxRedirects ?? MAX_REMOTE_REDIRECTS;
  const isSafeUrl = options.isSafeUrl ?? isSafePublicHttpsUrl;
  const signal = AbortSignal.timeout(
    options.timeoutMs ?? REMOTE_FETCH_TIMEOUT_MS
  );

  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!(await isSafeUrl(current))) {
      throw new BadRequestException(
        'URL must be a public HTTPS URL and cannot point to internal network addresses'
      );
    }

    let response: globalThis.Response;
    try {
      response = await doFetch(current, {
        redirect: 'manual',
        signal,
        // undici option, not in lib.dom fetch types
        dispatcher: ssrfSafeDispatcher,
      });
    } catch (err) {
      // DNS, refused connection, SSRF block, timeout: fetch rejects
      throw new BadRequestException('Failed to fetch URL', { cause: err });
    }

    if (REDIRECT_STATUS.has(response.status)) {
      const location = response.headers.get('location');
      try {
        await response.body?.cancel();
      } catch {
        // nothing to release
      }
      if (!location) {
        throw new BadRequestException('Failed to fetch URL');
      }
      try {
        current = new URL(location, current).toString();
      } catch {
        throw new BadRequestException('Failed to fetch URL');
      }
      continue;
    }

    if (!response.ok || !response.body) {
      throw new BadRequestException('Failed to fetch URL');
    }
    if (isObviouslyNotMedia(response.headers.get('content-type'))) {
      await response.body.cancel();
      throw new BadRequestException('Unsupported file type.');
    }
    return response;
  }

  throw new BadRequestException('Too many redirects.');
}
