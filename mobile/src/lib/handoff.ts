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

/** Where the app trades the sign-in code and verifier for a session (POST, run inside the WebView page). */
export function buildRedeemEndpoint(apiUrl: string): string {
  return `${apiUrl}/auth/mobile/redeem`;
}

/** Body of POST /auth/mobile/redeem. */
export function buildRedeemBody(code: string, verifier: string): { code: string; verifier: string } {
  return { code, verifier };
}

/** The server refuses the hand-off endpoints without this header (forces a CORS preflight cross-site). */
export const MOBILE_HEADERS = { 'x-vgh-mobile': '1' } as const;

/** True when the redeem response says the session was started. */
export function redeemSucceeded(result: { ok: boolean; body: unknown } | null | undefined): boolean {
  if (!result?.ok || !result.body || typeof result.body !== 'object') return false;
  return (result.body as Record<string, unknown>).ok === true;
}

export const SIGN_IN_FAILED_MESSAGE = 'Sign-in did not complete. Try again.';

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
