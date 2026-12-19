import { isConnectPath, LOGIN_PROVIDERS, type LoginProvider } from './handoff';
import { isSafeRelativePath } from './urls';

export type BridgeMessage =
  | { type: 'oauth-login'; provider: LoginProvider }
  | { type: 'connect-channel'; path: string }
  | { type: 'location'; path: string }
  | { type: 'native-result'; id: string; ok: boolean; status: number; body: unknown };

const ID_RE = /^[a-z0-9-]{8,64}$/i;

/**
 * Validate a raw string from window.ReactNativeWebView.postMessage.
 * Anything not on the allow-list returns null and is ignored.
 */
export function parseBridgeMessage(raw: unknown): BridgeMessage | null {
  if (typeof raw !== 'string' || raw.length > 20000) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const msg = data as Record<string, unknown>;

  switch (msg.type) {
    case 'oauth-login': {
      const provider = typeof msg.provider === 'string' ? msg.provider.toUpperCase() : '';
      if (!(LOGIN_PROVIDERS as readonly string[]).includes(provider)) return null;
      return { type: 'oauth-login', provider: provider as LoginProvider };
    }
    case 'connect-channel': {
      if (!isConnectPath(msg.path)) return null;
      return { type: 'connect-channel', path: msg.path };
    }
    case 'location': {
      if (!isSafeRelativePath(msg.path)) return null;
      return { type: 'location', path: msg.path };
    }
    case 'native-result': {
      if (typeof msg.id !== 'string' || !ID_RE.test(msg.id)) return null;
      return {
        type: 'native-result',
        id: msg.id,
        ok: msg.ok === true,
        status: typeof msg.status === 'number' ? msg.status : 0,
        body: msg.body,
      };
    }
    default:
      return null;
  }
}
