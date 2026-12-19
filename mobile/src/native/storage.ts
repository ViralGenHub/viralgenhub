import * as SecureStore from 'expo-secure-store';

const KEYS = {
  lockEnabled: 'vgh.lockEnabled',
  pushToken: 'vgh.pushToken',
  pushDisabled: 'vgh.pushDisabled',
  pushAsked: 'vgh.pushAsked',
} as const;

async function getFlag(key: string): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(key)) === '1';
  } catch {
    return false;
  }
}

async function setFlag(key: string, value: boolean): Promise<void> {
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
    try {
      return await SecureStore.getItemAsync(KEYS.pushToken);
    } catch {
      return null;
    }
  },
  async setPushToken(token: string | null): Promise<void> {
    try {
      if (token) await SecureStore.setItemAsync(KEYS.pushToken, token);
      else await SecureStore.deleteItemAsync(KEYS.pushToken);
    } catch {
      // ignore
    }
  },
};
