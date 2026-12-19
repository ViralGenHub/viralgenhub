import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

const KEYS = {
  lockEnabled: 'vgh.lockEnabled',
  pushToken: 'vgh.pushToken',
  pushDisabled: 'vgh.pushDisabled',
  pushAsked: 'vgh.pushAsked',
} as const;

/**
 * SecureStore (the iOS keychain) can survive an uninstall, so a lock preference or push flags from an earlier
 * install would otherwise come back. The marker below lives in the app's document folder, which is removed
 * with the app: if it is missing this is a fresh install, so the SecureStore keys are reset once.
 */
const INSTALL_MARKER = 'vgh-install-marker';

async function resetOnFreshInstall(): Promise<void> {
  try {
    const marker = new File(Paths.document, INSTALL_MARKER);
    if (marker.exists) return;
    await Promise.all(Object.values(KEYS).map((key) => SecureStore.deleteItemAsync(key).catch(() => undefined)));
    marker.create();
  } catch {
    // storage failures must never break the app
  }
}

let fresh: Promise<void> | null = null;
/** Every read waits for this, so a stale value from a previous install is never seen. */
export const ensureFreshInstall = (): Promise<void> => (fresh ??= resetOnFreshInstall());

async function getFlag(key: string): Promise<boolean> {
  await ensureFreshInstall();
  try {
    return (await SecureStore.getItemAsync(key)) === '1';
  } catch {
    return false;
  }
}

async function setFlag(key: string, value: boolean): Promise<void> {
  await ensureFreshInstall();
  try {
    if (value) await SecureStore.setItemAsync(key, '1');
    else await SecureStore.deleteItemAsync(key);
  } catch {
    // storage failures must never break the app
  }
}

export const storage = {
  getLockEnabled: () => getFlag(KEYS.lockEnabled),
  setLockEnabled: (v: boolean) => setFlag(KEYS.lockEnabled, v),
  getPushDisabled: () => getFlag(KEYS.pushDisabled),
  setPushDisabled: (v: boolean) => setFlag(KEYS.pushDisabled, v),
  getPushAsked: () => getFlag(KEYS.pushAsked),
  setPushAsked: (v: boolean) => setFlag(KEYS.pushAsked, v),
  async getPushToken(): Promise<string | null> {
    await ensureFreshInstall();
    try {
      return await SecureStore.getItemAsync(KEYS.pushToken);
    } catch {
      return null;
    }
  },
  async setPushToken(token: string | null): Promise<void> {
    await ensureFreshInstall();
    try {
      if (token) await SecureStore.setItemAsync(KEYS.pushToken, token);
      else await SecureStore.deleteItemAsync(KEYS.pushToken);
    } catch {
      // ignore
    }
  },
};
