jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }), { virtual: true });
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LocalStorage } from './local.storage';

describe('LocalStorage sizeOf / listObjects (retention worker)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vgh-ls-'));
    process.env.FRONTEND_URL = 'https://app.test';
    mkdirSync(join(dir, '2026', '12'), { recursive: true });
    writeFileSync(join(dir, '2026', '12', 'aaa.png'), '12345');
    writeFileSync(join(dir, '2026', '12', 'bbb.png'), '1234567');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reports the size of a file by public URL, undefined when missing or outside the directory', async () => {
    const s = new LocalStorage(dir);
    expect(await s.sizeOf('https://app.test/uploads/2026/12/aaa.png')).toBe(5);
    expect(await s.sizeOf('https://app.test/uploads/2026/12/nope.png')).toBeUndefined();
    expect(await s.sizeOf('/etc/passwd')).toBeUndefined();
    expect(await s.sizeOf('https://app.test/uploads/../../etc/passwd')).toBeUndefined();
  });

  it('lists objects in pages with a cursor', async () => {
    const s = new LocalStorage(dir);
    const first = await s.listObjects!(undefined, 1);
    expect(first.objects).toHaveLength(1);
    expect(first.objects[0]).toMatchObject({
      key: join('2026', '12', 'aaa.png'),
      url: 'https://app.test/uploads/' + join('2026', '12', 'aaa.png'),
      size: 5,
    });
    expect(first.next).toBe('1');
    const second = await s.listObjects!(first.next, 5);
    expect(second.objects.map((o) => o.size)).toEqual([7]);
    expect(second.next).toBeUndefined();
  });
});
