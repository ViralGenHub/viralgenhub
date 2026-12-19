import { APP_SCHEME } from './config';
import { isSafeRelativePath, toRelativePath } from './urls';

export type DeepLink =
  | { kind: 'auth'; code: string }
  | { kind: 'return'; path: string }
  | { kind: 'open'; path: string };

const CODE_RE = /^[A-Za-z0-9_-]{8,256}$/;

function queryParam(url: string, name: string): string | null {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return null;
  const query = url.slice(queryStart + 1).split('#')[0];
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    const key = decodeURIComponent(eq === -1 ? pair : pair.slice(0, eq));
    if (key !== name) continue;
    const raw = eq === -1 ? '' : pair.slice(eq + 1);
    try {
      return decodeURIComponent(raw.replace(/\+/g, ' '));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Parse an incoming link.
 *  viralgenhub://auth?code=X          -> sign-in hand-back
 *  viralgenhub://return?path=/launches -> return from a channel connection
 *  https://<base host>/<path>          -> open that path in the WebView
 */
export function parseDeepLink(url: string | null | undefined, baseUrl: string): DeepLink | null {
  if (!url || typeof url !== 'string') return null;

  const schemePrefix = `${APP_SCHEME}://`;
  if (url.toLowerCase().startsWith(schemePrefix)) {
    const rest = url.slice(schemePrefix.length);
    const host = rest.split(/[/?#]/)[0].toLowerCase();
    if (host === 'auth') {
      const code = queryParam(url, 'code');
      return code && CODE_RE.test(code) ? { kind: 'auth', code } : null;
    }
    if (host === 'return') {
      const path = queryParam(url, 'path');
      return { kind: 'return', path: isSafeRelativePath(path) ? path : '/launches' };
    }
    return null;
  }

  const relative = toRelativePath(url, baseUrl);
  if (relative && isSafeRelativePath(relative)) {
    return { kind: 'open', path: relative };
  }
  return null;
}

/** data.url from a notification: relative paths only. */
export function notificationTargetPath(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const url = (data as Record<string, unknown>).url;
  return isSafeRelativePath(url) ? url : null;
}
