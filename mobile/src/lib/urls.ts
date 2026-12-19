export type TabKey = 'calendar' | 'ideas' | 'analytics';

export const TAB_PATHS: Record<TabKey, string> = {
  calendar: '/launches',
  ideas: '/ideas',
  analytics: '/analytics',
};

/** A path the app may load inside the WebView: starts with one "/", never "//", no backslash or control chars. */
export function isSafeRelativePath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  if (path.length === 0 || path.length > 2048) return false;
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  if (path.startsWith('/\\')) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return false;
  return true;
}

/**
 * A path that came from outside the app's own UI (return link, push data.url): safe relative path AND not
 * the API, the auth endpoints or the mobile hand-off pages. Percent-encoding, dot segments and case are
 * resolved first so /%61pi/x, /launches/../api/x and /API/x are caught too.
 */
export function isSafeExternalPath(path: unknown): path is string {
  if (!isSafeRelativePath(path)) return false;
  let pathname = path.slice(0, path.search(/[?#]/) === -1 ? undefined : path.search(/[?#]/));
  try {
    // decode twice: a double-encoded segment must not slip through
    pathname = decodeURIComponent(decodeURIComponent(pathname));
  } catch {
    return false;
  }
  if (/[\u0000-\u001f\u007f\\]/.test(pathname)) return false;
  const out: string[] = [];
  for (const part of pathname.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  const first = (out[0] ?? '').toLowerCase();
  if (first === 'api' || first === 'auth') return false;
  if (first === 'mobile') return false;
  return true;
}

export function hostOf(url: string): string | null {
  const match = /^https?:\/\/([^/?#]+)/i.exec(url);
  if (!match) return null;
  const authority = match[1];
  // reject userinfo tricks like https://app.viralgenhub.com@evil.com
  if (authority.includes('@')) return null;
  return authority.toLowerCase();
}

/** True when the URL stays on the app's own host (and scheme is http or https). */
export function isInternalUrl(url: string, baseUrl: string): boolean {
  const host = hostOf(url);
  const baseHost = hostOf(baseUrl);
  if (!host || !baseHost) return false;
  return host === baseHost;
}

/** True when a bridge message comes from a page on the base host over https. */
export function isTrustedOrigin(url: unknown, baseUrl: string): boolean {
  return typeof url === 'string' && /^https:\/\//i.test(url) && isInternalUrl(url, baseUrl);
}

/** Turn a safe relative path into an absolute URL on the base. Null when unsafe. */
export function toAbsoluteUrl(path: string, baseUrl: string): string | null {
  if (!isSafeRelativePath(path)) return null;
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

/** Relative path (with query) of an internal absolute URL, or null. */
export function toRelativePath(url: string, baseUrl: string): string | null {
  if (!isInternalUrl(url, baseUrl)) return null;
  const rest = url.replace(/^https?:\/\/[^/?#]+/i, '');
  if (rest === '') return '/';
  if (rest.startsWith('?') || rest.startsWith('#')) return `/${rest}`;
  return rest;
}

export function pathnameOf(path: string): string {
  const cut = path.search(/[?#]/);
  return cut === -1 ? path : path.slice(0, cut);
}

/** Which native tab matches the WebView's current location. Null for everything else. */
export function tabForPath(path: string): TabKey | null {
  const pathname = pathnameOf(path);
  for (const key of Object.keys(TAB_PATHS) as TabKey[]) {
    const base = TAB_PATHS[key];
    if (pathname === base || pathname.startsWith(`${base}/`)) return key;
  }
  return null;
}

/** Signed out = on the auth pages. */
export function isAuthPath(path: string): boolean {
  const pathname = pathnameOf(path);
  return pathname === '/auth' || pathname.startsWith('/auth/');
}

/** The one-time return pages shown in the system browser; never signed-in state of the WebView. */
export function isMobileReturnPath(path: string): boolean {
  return pathnameOf(path).startsWith('/mobile/return');
}
