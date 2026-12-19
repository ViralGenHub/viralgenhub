const mockStore = new Map<string, string>();
let mockMarkerExists = false;
let mockMarkerCreated = 0;

jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockStore.set(k, v),
  deleteItemAsync: async (k: string) => void mockStore.delete(k),
}));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc' },
  File: class {
    get exists() {
      return mockMarkerExists;
    }
    create() {
      mockMarkerExists = true;
      mockMarkerCreated += 1;
    }
  },
}));

describe('first launch after install', () => {
  it('resets lock-related SecureStore keys once, when the install marker is missing', async () => {
    mockStore.set('vgh.lockEnabled', '1'); // survived an iOS reinstall in the keychain
    mockStore.set('vgh.pushAsked', '1');
    const { storage } = require('../src/native/storage') as typeof import('../src/native/storage');
    expect(await storage.getLockEnabled()).toBe(false);
    expect(mockMarkerCreated).toBe(1);
    await storage.setLockEnabled(true);
    expect(await storage.getLockEnabled()).toBe(true);
    expect(mockMarkerCreated).toBe(1); // not reset again in this install
  });
  it('leaves the keys alone when the marker exists', async () => {
    jest.resetModules();
    mockMarkerExists = true;
    mockStore.set('vgh.lockEnabled', '1');
    const { storage } = require('../src/native/storage') as typeof import('../src/native/storage');
    expect(await storage.getLockEnabled()).toBe(true);
  });
});
