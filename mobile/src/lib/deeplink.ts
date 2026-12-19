import { APP_SCHEME } from './config';
import { isSafeExternalPath } from './urls';

export type DeepLink = { kind: 'return'; path: string };

const CODE_RE = /^[A-Za-z0-9_-]{8,256}$/;

function queryParam(url: string, name: string): string | null {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return null;
  const query = url.slice(queryStart + 1).split('#')[0];
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    try {
      const key = decodeURIComponent(eq === -1 ? pair : pair.slice(0, eq));
      if (key !== name) continue;
      const raw = eq === -1 ? '' : pair.slice(eq + 1);
      return decodeURIComponent(raw.replace(/\+/g, ' '));
    } catch {
      return null;
    }
  }
  return null;
}

function schemeHost(url: string): string | null {
  const prefix = `${APP_SCHEME}://`;
  if (!url.toLowerCase().startsWith(prefix)) return null;
  return url.slice(prefix.length).split(/[/?#]/)[0].toLowerCase();
}

/**
 * Links that reach the app from outside (Linking events, cold-start URL).
 *  viralgenhub://return?path=/launches -> return from a channel connection
 * Everything else, including viralgenhub://auth, is ignored: sign-in codes are taken only from the
 * result of the auth session the app itself opened (see parseAuthResult).
 */
export function parseDeepLink(url: string | null | undefined): DeepLink | null {
  if (!url || typeof url !== 'string') return null;
  if (schemeHost(url) !== 'return') return null;
  const path = queryParam(url, 'path');
  return { kind: 'return', path: isSafeExternalPath(path) ? path : '/launches' };
}

/** The sign-in code from the auth session result `viralgenhub://auth?code=X`, or null. */
export function parseAuthResult(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  if (schemeHost(url) !== 'auth') return null;
  const code = queryParam(url, 'code');
  return code && CODE_RE.test(code) ? code : null;
}

/** data.url from a notification: relative paths only. */
export function notificationTargetPath(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const url = (data as Record<string, unknown>).url;
  return isSafeExternalPath(url) ? url : null;
}
