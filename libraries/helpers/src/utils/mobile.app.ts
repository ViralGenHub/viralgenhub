// Helpers for the native app shell (Expo WebView app). Pure, no browser or
// server imports, so the backend and the frontend share them.

export const NATIVE_APP_UA_MARKER = 'ViralGenHubApp/';

// the app adds `ViralGenHubApp/<version>` to the WebView user agent
export const isNativeAppUserAgent = (ua?: string | null): boolean =>
  typeof ua === 'string' && ua.includes(NATIVE_APP_UA_MARKER);

// `next` after a hand-off: a relative path on this site, never another origin.
// "//host", "/\host", control characters and anything not starting with "/"
// fall back to "/".
export const safeNextPath = (next?: unknown): string => {
  if (typeof next !== 'string' || next.length === 0 || next.length > 2000) {
    return '/';
  }
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/';
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(next)) {
    return '/';
  }
  return next;
};

export type MobileMarker = 'login' | 'connect';

export const MOBILE_MARKER_COOKIE = 'vgh_mobile';

export const parseMobileMarker = (value?: unknown): MobileMarker | null =>
  value === 'login' || value === 'connect' ? value : null;

// `/launches?compose=1&text=...&media=id1,id2` (share into ViralGenHub)
export type ComposeQuery = { text: string; media: string[] } | null;

export const MAX_COMPOSE_MEDIA = 10;
export const MAX_COMPOSE_TEXT = 5000;

export const parseComposeQuery = (
  params: URLSearchParams | Record<string, string | undefined | null>
): ComposeQuery => {
  const get = (k: string) =>
    params instanceof URLSearchParams ? params.get(k) : params[k];
  if (get('compose') !== '1') {
    return null;
  }
  const text = String(get('text') || '').slice(0, MAX_COMPOSE_TEXT);
  const media = Array.from(
    new Set(
      String(get('media') || '')
        .split(',')
        .map((m) => m.trim())
        // media ids are uuids / cuids: letters, digits, dash, underscore
        .filter((m) => /^[A-Za-z0-9_-]{1,64}$/.test(m))
    )
  ).slice(0, MAX_COMPOSE_MEDIA);
  return { text, media };
};

// Expo push tokens: ExponentPushToken[xxxx] or ExpoPushToken[xxxx]
export const EXPO_PUSH_TOKEN_REGEX = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/;
