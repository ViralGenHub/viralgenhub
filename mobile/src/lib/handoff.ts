import { isSafeRelativePath } from './urls';

export const LOGIN_PROVIDERS = ['GOOGLE', 'APPLE', 'GITHUB', 'GENERIC'] as const;
export type LoginProvider = (typeof LOGIN_PROVIDERS)[number];

/** The only kind of path a channel connection may open. */
export const CONNECT_PATH_PREFIX = '/mobile/connect?start=%2Fintegrations%2Fsocial%2F';

export function isConnectPath(path: unknown): path is string {
  return isSafeRelativePath(path) && path.startsWith(CONNECT_PATH_PREFIX);
}

/** Page opened in the system browser to sign in. */
export function buildLoginUrl(baseUrl: string, challenge: string, provider: LoginProvider): string {
  return `${baseUrl}/auth?mobile=login&challenge=${encodeURIComponent(challenge)}&via=${provider}`;
}

/** Redeem URL loaded in the WebView once the auth session returned a code for this verifier. */
export function buildRedeemUrl(apiUrl: string, code: string, verifier: string, next: string = '/launches'): string {
  const safeNext = isSafeRelativePath(next) ? next : '/';
  return (
    `${apiUrl}/auth/mobile/redeem?code=${encodeURIComponent(code)}` +
    `&verifier=${encodeURIComponent(verifier)}&next=${encodeURIComponent(safeNext)}`
  );
}

/** Web page opened in the system browser to connect a channel. */
export function buildConnectUrl(baseUrl: string, code: string, path: string): string | null {
  if (!isConnectPath(path)) return null;
  return `${baseUrl}/mobile/continue?code=${encodeURIComponent(code)}&next=${encodeURIComponent(path)}`;
}

/** Body of POST /user/mobile/handoff for a channel connection. */
export const CONNECT_HANDOFF_BODY = { purpose: 'connect' } as const;

/** Pull `code` out of the handoff response body. */
export function extractHandoffCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const code = (body as Record<string, unknown>).code;
  return typeof code === 'string' && code.length > 0 ? code : null;
}
