jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

import CloudflareStorage from './cloudflare.storage';

const base = 'https://media.example.test';
const storage = new (CloudflareStorage as any)(
  'account',
  'key',
  'secret',
  'auto',
  'bucket',
  base + '/'
);

describe('CloudflareStorage.isStoredUrl', () => {
  it.each([`${base}/a.mp4`, `${base}/2026/10/26/x.mp4`])(
    'accepts a file of the bucket: %s',
    (url) => expect(storage.isStoredUrl(url)).toBe(true)
  );

  it.each([
    'https://elsewhere.example/a.mp4',
    `${base}.elsewhere.example/a.mp4`,
    'https://user@media.example.test/a.mp4',
    `${base}@elsewhere.example/a.mp4`,
    `${base}/`,
    `${base}/2026//x.mp4`,
    `${base}/2026/../x.mp4`,
    `${base}/2026/./x.mp4`,
    `${base}/2026/%2e%2e/x.mp4`,
    `${base}/2026%2Fx.mp4`,
    `${base}/2026%5cx.mp4`,
    `${base}/2026\\x.mp4`,
    `${base}/2026/.\t./x.mp4`,
    `${base}/a.mp4?x=1`,
    `${base}/a.mp4#x`,
  ])('refuses %j', (url) => expect(storage.isStoredUrl(url)).toBe(false));
});
