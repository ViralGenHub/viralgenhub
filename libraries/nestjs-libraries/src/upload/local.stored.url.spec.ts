jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

import { LocalStorage } from './local.storage';

const base = 'https://app.example.test';
const storage = new LocalStorage('/uploads');

describe('LocalStorage.isStoredUrl', () => {
  beforeAll(() => {
    process.env.FRONTEND_URL = base;
  });

  it('accepts a stored file', () => {
    expect(storage.isStoredUrl(`${base}/uploads/2026/10/26/x.mp4`)).toBe(true);
  });

  it.each([
    `${base}/uploads/%2e%2e/api/x`,
    `${base}/uploads/%2E%2E/api/x`,
    `${base}/uploads/..\\api\\x`,
    `${base}/uploads/a%2f..%2fapi`,
    `${base}/uploads/a%5cb`,
    `${base}/uploads/../api/x`,
    `${base}/uploads/.\t./api/x`,
    `${base}/uploads/a//b.mp4`,
    `${base}/uploads/`,
    `${base}/uploads/a.mp4?x=1`,
    'https://elsewhere.example/uploads/a.mp4',
  ])('refuses %j', (url) => expect(storage.isStoredUrl(url)).toBe(false));
});
