import { isSafeRelativePath } from './urls';

/** Page the app opens in the system browser to sign in (contract item 7). */
export function buildLoginUrl(baseUrl: string): string {
  return `${baseUrl}/auth?mobile=login`;
}

/** Redeem URL loaded in the WebView after `viralgenhub://auth?code=X`. */
export function buildRedeemUrl(apiUrl: string, code: string, next: string = '/launches'): string {
  const safeNext = isSafeRelativePath(next) ? next : '/';
  return `${apiUrl}/auth/mobile/redeem?code=${encodeURIComponent(code)}&next=${encodeURIComponent(safeNext)}`;
}

/** Redeem URL opened in the system browser to connect a channel (marker mobile=connect). */
export function buildConnectUrl(apiUrl: string, code: string, path: string): string | null {
  if (!isSafeRelativePath(path)) return null;
  return `${buildRedeemUrl(apiUrl, code, path)}&mobile=connect`;
}

/** Pull `code` out of the handoff response body. */
export function extractHandoffCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const code = (body as Record<string, unknown>).code;
  return typeof code === 'string' && code.length > 0 ? code : null;
}
