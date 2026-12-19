// "Add channel" inside the app: the provider's OAuth page cannot open in the
// WebView, so the app opens this web path in the phone's own browser. The page
// at /mobile/connect asks the server for the provider URL and goes there.

export const CONNECT_PAGE = '/mobile/connect';
const API_PREFIX = '/integrations/social/';

// `apiPath` is the server path the web app would have called, e.g.
// `/integrations/social/x?onboarding=true`.
export const buildConnectPath = (apiPath: string): string =>
  `${CONNECT_PAGE}?start=${encodeURIComponent(apiPath)}`;

// Only the connect-start API is allowed, never another path or a full URL.
export const parseConnectStart = (start?: string | null): string | null => {
  if (!start || start.length > 2000) {
    return null;
  }
  if (!start.startsWith(API_PREFIX) || start.includes('//')) {
    return null;
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(start)) {
    return null;
  }
  const rest = start.slice(API_PREFIX.length).split('?')[0];
  return /^[A-Za-z0-9_-]+$/.test(rest) ? start : null;
};

// where the app should go once a connect finished in the browser
export const CONNECT_RETURN_PATH = '/launches';
export const returnToAppUrl = (kind: 'login' | 'connect', code?: string) =>
  kind === 'login'
    ? `viralgenhub://auth?code=${encodeURIComponent(code || '')}`
    : `viralgenhub://return?path=${CONNECT_RETURN_PATH}`;
