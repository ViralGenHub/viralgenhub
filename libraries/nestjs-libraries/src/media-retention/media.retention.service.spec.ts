import 'reflect-metadata';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/account-purge/account-purge.repository',
  () => ({ AccountPurgeRepository: class {} })
);
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: { set: jest.fn(), get: jest.fn(), del: jest.fn() },
}));
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));
jest.mock('./media.retention.repository', () => ({
  MediaRetentionRepository: class {},
}));

import { MediaRetentionService } from './media.retention.service';
import { PostRef } from './media.reference';
import { DAY_MS, GIB } from './media.retention.config';

const NOW = new Date('2026-12-11T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY_MS);

let dir: string;
const OLD_ENV = { ...process.env };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vgh-retention-'));
  process.env.STORAGE_PROVIDER = 'local';
  process.env.UPLOAD_DIRECTORY = dir;
  process.env.FRONTEND_URL = 'https://app.test';
  delete process.env.MEDIA_ORPHAN_OBJECT_SWEEP;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  process.env = { ...OLD_ENV };
});

const urlOf = (name: string) => `https://app.test/uploads/2026/12/${name}`;
const fileOf = (name: string) => join(dir, '2026', '12', name);
const makeFile = (name: string, ageDays = 100) => {
  mkdirSync(join(dir, '2026', '12'), { recursive: true });
  writeFileSync(fileOf(name), 'bytes');
  const t = daysAgo(ageDays);
  utimesSync(fileOf(name), t, t);
};

interface Row {
  id: string;
  organizationId: string;
  name: string;
  path: string;
  thumbnail: string | null;
  fileSize: number;
  status: string;
  createdAt: Date;
  type: string;
  deletedAt: Date | null;
  expiredAt: Date | null;
  fileRemovedAt: Date | null;
}

const fakeRepo = (initial: { rows: Row[]; posts: PostRef[]; used?: number }) => {
  const rows = initial.rows;
  const posts = initial.posts;
  const repo: any = {
    usedBytes: jest.fn(async () => initial.used ?? 0),
    liveMedia: jest.fn(async (org: string) =>
      rows.filter(
        (r) => r.organizationId === org && !r.deletedAt && !r.expiredAt
      )
    ),
    mediaByIds: jest.fn(async (org: string, ids: string[]) =>
      rows.filter(
        (r) =>
          r.organizationId === org &&
          ids.includes(r.id) &&
          !r.deletedAt &&
          !r.expiredAt
      )
    ),
    orgPostRefs: jest.fn(async () => posts),
    orgOtherRefs: jest.fn(async () => ({ texts: [], mediaIds: [] })),
    // the just-in-time look straight at the "database"
    blockingReference: jest.fn(async (key: string) =>
      posts.some(
        (p) =>
          (p.image || '').toLowerCase().includes(key) &&
          (p.state === 'QUEUE' || p.state === 'DRAFT' || p.intervalInDays)
      )
        ? 'scheduled'
        : null
    ),
    countOtherMediaUsingFile: jest.fn(async (path: string, id: string) =>
      rows.filter((r) => r.id !== id && !r.fileRemovedAt && r.path === path)
        .length
    ),
    referencedAnywhere: jest.fn(async (key: string) =>
      rows.some((r) => r.path.toLowerCase().includes(key)) ||
      posts.some((p) => (p.image || '').toLowerCase().includes(key))
    ),
    orgIdsWithMedia: jest.fn(async (after: string | undefined) =>
      [...new Set(rows.filter((r) => !r.deletedAt && !r.expiredAt).map((r) => r.organizationId))]
        .sort()
        .filter((o) => !after || o > after)
    ),
    pendingRemoval: jest.fn(async () =>
      rows.filter((r) => !r.fileRemovedAt && (r.deletedAt || r.expiredAt))
    ),
    needSizes: jest.fn(async () => rows.filter((r) => !r.fileSize && !r.deletedAt)),
    setSize: jest.fn(async (id: string, size: number) => {
      rows.find((r) => r.id === id)!.fileSize = size;
    }),
    markExpired: jest.fn(async (id: string, now: Date, thumb: string | null) => {
      const r = rows.find((x) => x.id === id)!;
      r.expiredAt = now;
      if (thumb) r.thumbnail = thumb;
    }),
    markFileRemoved: jest.fn(async (id: string, now: Date, hide: boolean) => {
      const r = rows.find((x) => x.id === id)!;
      r.fileRemovedAt = now;
      if (hide) r.deletedAt = r.deletedAt || now;
    }),
    markHidden: jest.fn(async (id: string, now: Date) => {
      rows.find((x) => x.id === id)!.deletedAt = now;
    }),
    updatePostImage: jest.fn(async (id: string, json: string) => {
      posts.find((p) => p.id === id)!.image = json;
    }),
    postImages: jest.fn(async (ids: string[]) =>
      posts.filter((p) => ids.includes(p.id))
    ),
  };
  return { repo, rows, posts };
};

const row = (id: string, name: string, over: Partial<Row> = {}): Row => ({
  id,
  organizationId: 'org1',
  name,
  path: urlOf(name),
  thumbnail: null,
  fileSize: 1000,
  status: 'ready',
  createdAt: daysAgo(100),
  type: 'image',
  deletedAt: null,
  expiredAt: null,
  fileRemovedAt: null,
  ...over,
});
const post = (id: string, name: string, over: Partial<PostRef> = {}): PostRef => ({
  id,
  state: 'PUBLISHED',
  image: JSON.stringify([{ id: 'x', path: urlOf(name) }]),
  content: '',
  updatedAt: daysAgo(40),
  publishDate: daysAgo(40),
  intervalInDays: null,
  ...over,
});

const build = (state: Parameters<typeof fakeRepo>[0]) => {
  const f = fakeRepo(state);
  const service = new MediaRetentionService(f.repo);
  service.storageFactory = async () => ({ removeFile: jest.fn() } as any);
  service.thumbnailer = jest.fn(async (m: any) => `https://app.test/uploads/2026/12/thumb-of-${m.id}.jpg`);
  service.orphanCursor = { get: async () => undefined, set: async () => undefined };
  return { service, ...f };
};

describe('quota', () => {
  it('refuses when the library is full or the upload does not fit, allows otherwise', async () => {
    const { service } = build({ rows: [], posts: [], used: 10 * GIB });
    await expect(service.assertCanStore('org1', 1000)).rejects.toMatchObject({
      status: 413,
    });
    const b = build({ rows: [], posts: [], used: 9 * GIB });
    await expect(b.service.assertCanStore('org1', 2 * GIB)).rejects.toMatchObject({
      status: 413,
    });
    await expect(b.service.assertCanStore('org1', 100)).resolves.toBeUndefined();
    // unknown size (0): only a full library refuses
    await expect(b.service.assertCanStore('org1', 0)).resolves.toBeUndefined();
  });

  it('usage reports level for the banner', async () => {
    const { service } = build({ rows: [], posts: [], used: 9.6 * GIB });
    expect(await service.usage('org1')).toMatchObject({
      level: 'critical',
      percent: 96,
    });
  });
});

describe('daily run', () => {
  it('DRY-RUN (the default) reports but deletes and rewrites nothing', async () => {
    makeFile('aaaaaa1.png');
    const { service, repo, posts } = build({
      rows: [row('m1', 'aaaaaa1.png')],
      posts: [post('p1', 'aaaaaa1.png')],
    });
    const before = posts[0].image;
    const report = await service.runDaily({ now: NOW, mode: 'dry-run' });
    expect(report.expired).toMatchObject({ due: 1, done: 1 });
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(true);
    expect(posts[0].image).toBe(before);
    expect(repo.markExpired).not.toHaveBeenCalled();
    expect(repo.markFileRemoved).not.toHaveBeenCalled();
  });

  it('mode off does nothing at all', async () => {
    const { service, repo } = build({ rows: [row('m1', 'aaaaaa1.png')], posts: [] });
    await service.runDaily({ now: NOW, mode: 'off' });
    expect(repo.orgIdsWithMedia).not.toHaveBeenCalled();
  });

  it('ON: retires a published file 30+ days after last use: thumbnail, posts flagged, file gone, row closed', async () => {
    makeFile('aaaaaa1.png');
    const { service, rows, posts } = build({
      rows: [row('m1', 'aaaaaa1.png')],
      posts: [post('p1', 'aaaaaa1.png')],
    });
    const report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.expired.done).toBe(1);
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(false);
    const item = JSON.parse(posts[0].image!)[0];
    expect(item).toMatchObject({
      expired: 'expired',
      path: 'https://app.test/uploads/2026/12/thumb-of-m1.jpg',
      expiredPath: urlOf('aaaaaa1.png'),
    });
    expect(rows[0].expiredAt).toEqual(NOW);
    expect(rows[0].fileRemovedAt).toEqual(NOW);
    expect(rows[0].thumbnail).toContain('thumb-of-m1');
  });

  it('ON: a file used by a published post 10 days ago is kept', async () => {
    makeFile('aaaaaa1.png');
    const { service, rows } = build({
      rows: [row('m1', 'aaaaaa1.png')],
      posts: [
        post('p1', 'aaaaaa1.png'),
        post('p2', 'aaaaaa1.png', { updatedAt: daysAgo(10), publishDate: daysAgo(10) }),
      ],
    });
    const report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.expired.due).toBe(0);
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(true);
    expect(rows[0].expiredAt).toBeNull();
  });

  it('ON: NEVER touches media of queued, draft or recurring posts, however old', async () => {
    for (const n of ['q', 'd', 'r']) makeFile(`${n}aaaaa1.png`);
    const { service, rows } = build({
      rows: [
        row('mq', 'qaaaaa1.png'),
        row('md', 'daaaaa1.png'),
        row('mr', 'raaaaa1.png'),
      ],
      posts: [
        post('pq', 'qaaaaa1.png', { state: 'QUEUE' }),
        post('pd', 'daaaaa1.png', { state: 'DRAFT' }),
        post('pr', 'raaaaa1.png', { intervalInDays: 7 }),
      ],
    });
    const report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.expired.done).toBe(0);
    for (const n of ['q', 'd', 'r']) {
      expect(existsSync(fileOf(`${n}aaaaa1.png`))).toBe(true);
    }
    expect(rows.every((r) => !r.expiredAt && !r.deletedAt)).toBe(true);
  });

  it('ON: the just-in-time database check stops a delete the index missed', async () => {
    makeFile('aaaaaa1.png');
    const { service, repo, rows } = build({
      rows: [row('m1', 'aaaaaa1.png')],
      posts: [post('p1', 'aaaaaa1.png')],
    });
    // someone queued the file after the index was built
    repo.blockingReference.mockResolvedValue('scheduled');
    const report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.expired.done).toBe(0);
    expect(report.skipped.scheduled).toBe(1);
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(true);
    expect(rows[0].expiredAt).toBeNull();
  });

  it('ON: only files in our own storage are deleted', async () => {
    const { service, rows } = build({
      rows: [
        row('m1', 'aaaaaa1.png', { path: 'https://elsewhere.example.com/aaaaaa1.png' }),
      ],
      posts: [post('p1', 'aaaaaa1.png')],
    });
    const report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.skipped['not-our-storage']).toBe(1);
    expect(rows[0].expiredAt).toBeNull();
  });

  it('ON: a file another media row still uses is not deleted from storage', async () => {
    makeFile('aaaaaa1.png');
    const { service, rows, repo } = build({
      rows: [row('m1', 'aaaaaa1.png')],
      posts: [post('p1', 'aaaaaa1.png')],
    });
    // another workspace's row points at the same stored file
    repo.countOtherMediaUsingFile.mockResolvedValue(1);
    await service.runDaily({ now: NOW, mode: 'on' });
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(true);
    expect(rows[0].expiredAt).toBeTruthy();
  });

  it('ON: hard cap per run stops the run and says so', async () => {
    const names = ['aaaaaa1', 'bbbbbb2', 'cccccc3', 'dddddd4'].map((n) => `${n}.png`);
    names.forEach((n) => makeFile(n));
    const { service } = build({
      rows: names.map((n, i) => row(`m${i}`, n)),
      posts: names.map((n, i) => post(`p${i}`, n)),
    });
    const report = await service.runDaily({ now: NOW, mode: 'on', cap: 2 });
    expect(report.expired.done).toBe(2);
    expect(report.capped).toBe(true);
    expect(names.filter((n) => existsSync(fileOf(n))).length).toBe(2);
  });

  it('ON: a failed storage delete leaves the row pending and retries it next run', async () => {
    makeFile('aaaaaa1.png');
    const { service, rows } = build({
      rows: [row('m1', 'aaaaaa1.png')],
      posts: [post('p1', 'aaaaaa1.png')],
    });
    // the first attempt fails because the file is read-only: simulate by
    // removing the directory permission is flaky, so mimic with a bad path:
    // make unlink fail by turning the file into a directory
    rmSync(fileOf('aaaaaa1.png'));
    mkdirSync(fileOf('aaaaaa1.png'));
    await service.runDaily({ now: NOW, mode: 'on' });
    expect(rows[0].expiredAt).toBeTruthy();
    expect(rows[0].fileRemovedAt).toBeNull();
    // next run: now the file is a normal file again and gets removed
    rmSync(fileOf('aaaaaa1.png'), { recursive: true });
    writeFileSync(fileOf('aaaaaa1.png'), 'x');
    const second = await service.runDaily({ now: NOW, mode: 'on' });
    expect(second.pending.done).toBe(1);
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(false);
    expect(rows[0].fileRemovedAt).toEqual(NOW);
  });

  it('ON: a legacy soft-deleted row (only deletedAt set) gets its file removed when nothing uses it', async () => {
    makeFile('aaaaaa1.png');
    const { service, rows } = build({
      rows: [row('m1', 'aaaaaa1.png', { deletedAt: daysAgo(50) })],
      posts: [],
    });
    const report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.pending.done).toBe(1);
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(false);
    expect(rows[0].fileRemovedAt).toEqual(NOW);
  });

  it('ON: a legacy soft-deleted row still shown by a queued post keeps its file', async () => {
    makeFile('aaaaaa1.png');
    const { service } = build({
      rows: [row('m1', 'aaaaaa1.png', { deletedAt: daysAgo(50) })],
      posts: [post('p1', 'aaaaaa1.png', { state: 'QUEUE' })],
    });
    await service.runDaily({ now: NOW, mode: 'on' });
    expect(existsSync(fileOf('aaaaaa1.png'))).toBe(true);
  });

  it('fills in missing sizes from storage', async () => {
    makeFile('aaaaaa1.png');
    const { service, rows } = build({
      rows: [row('m1', 'aaaaaa1.png', { fileSize: 0 })],
      posts: [],
    });
    service.storageFactory = async () =>
      ({ removeFile: jest.fn(), sizeOf: async () => 4242 } as any);
    await service.runDaily({ now: NOW, mode: 'on' });
    expect(rows[0].fileSize).toBe(4242);
  });
});

describe('orphan objects', () => {
  const listing = (names: string[], ageDays: number) => async () => ({
    objects: names.map((n) => ({
      key: `2026/12/${n}`,
      url: urlOf(n),
      size: 10,
      modified: daysAgo(ageDays),
    })),
    next: undefined,
  });

  it('reports unreferenced old objects but deletes only when the flag is on', async () => {
    makeFile('oooooo1.png');
    makeFile('aaaaaa1.png');
    const removeFile = jest.fn();
    const { service } = build({
      rows: [row('m1', 'aaaaaa1.png')],
      posts: [],
    });
    service.storageFactory = async () =>
      ({ removeFile, listObjects: listing(['oooooo1.png', 'aaaaaa1.png'], 30) } as any);

    let report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.orphanObjects).toMatchObject({ candidates: 1, removed: 0 });
    expect(removeFile).not.toHaveBeenCalled();

    process.env.MEDIA_ORPHAN_OBJECT_SWEEP = 'on';
    report = await service.runDaily({ now: NOW, mode: 'on' });
    expect(report.orphanObjects.removed).toBe(1);
    expect(removeFile).toHaveBeenCalledTimes(1);
    expect(removeFile).toHaveBeenCalledWith(urlOf('oooooo1.png'));
  });

  it('never removes objects younger than 7 days or in dry-run', async () => {
    process.env.MEDIA_ORPHAN_OBJECT_SWEEP = 'on';
    const removeFile = jest.fn();
    const { service } = build({ rows: [], posts: [] });
    service.storageFactory = async () =>
      ({ removeFile, listObjects: listing(['newnew1.png'], 2) } as any);
    await service.runDaily({ now: NOW, mode: 'on' });
    service.storageFactory = async () =>
      ({ removeFile, listObjects: listing(['oldold1.png'], 30) } as any);
    (service as any)._storage = undefined;
    await service.runDaily({ now: NOW, mode: 'dry-run' });
    expect(removeFile).not.toHaveBeenCalled();
  });
});

describe('user clean-up and delete', () => {
  const setup = () => {
    ['pub1', 'pub2', 'new1', 'unu1', 'sch1'].forEach((n) => makeFile(`${n}aaaa.png`));
    return build({
      rows: [
        row('pub-old', 'pub1aaaa.png'),
        row('pub-new', 'pub2aaaa.png'),
        row('unused', 'unu1aaaa.png'),
        row('sched', 'sch1aaaa.png'),
      ],
      posts: [
        post('p1', 'pub1aaaa.png', { updatedAt: daysAgo(8), publishDate: daysAgo(8) }),
        post('p2', 'pub2aaaa.png', { updatedAt: daysAgo(2), publishDate: daysAgo(2) }),
        post('p3', 'sch1aaaa.png', { state: 'DRAFT' }),
      ],
    });
  };

  it('preview counts and sizes each preset and deletes nothing', async () => {
    const { service, rows } = setup();
    expect(await service.previewCleanup('org1', { preset: 'published_older_7d' }, NOW)).toMatchObject({ count: 1, bytes: 1000 });
    expect(await service.previewCleanup('org1', { preset: 'all_published' }, NOW)).toMatchObject({ count: 2, bytes: 2000 });
    expect(await service.previewCleanup('org1', { preset: 'unused' }, NOW)).toMatchObject({ count: 1 });
    expect(rows.every((r) => !r.deletedAt && !r.expiredAt)).toBe(true);
  });

  it('"unused" leaves files younger than an hour (a picture being composed)', async () => {
    const { service, rows } = setup();
    rows.find((r) => r.id === 'unused')!.createdAt = new Date(NOW.getTime() - 5 * 60000);
    expect(await service.previewCleanup('org1', { preset: 'unused' }, NOW)).toMatchObject({ count: 0 });
  });

  it('cleanup of a preset deletes files for real and keeps scheduled ones', async () => {
    const { service, rows } = setup();
    const res = await service.cleanup('org1', { preset: 'all_published' }, NOW);
    expect(res).toMatchObject({ deleted: 2, bytes: 2000 });
    expect(existsSync(fileOf('pub1aaaa.png'))).toBe(false);
    expect(existsSync(fileOf('pub2aaaa.png'))).toBe(false);
    expect(existsSync(fileOf('sch1aaaa.png'))).toBe(true);
    expect(existsSync(fileOf('unu1aaaa.png'))).toBe(true);
    expect(rows.find((r) => r.id === 'sched')!.deletedAt).toBeNull();
    // the posts that showed them now say removed
    expect(JSON.parse((await (service as any)._repository.postImages(['p1']))[0].image)[0].expired).toBe('removed');
  });

  it('selecting ticked ids: scheduled ones are blocked and counted, the rest go', async () => {
    const { service } = setup();
    const preview = await service.previewCleanup('org1', { ids: ['sched', 'unused'] }, NOW);
    expect(preview).toMatchObject({ count: 1, blockedScheduled: 1 });
    const res = await service.cleanup('org1', { ids: ['sched', 'unused'] }, NOW);
    expect(res).toMatchObject({ deleted: 1, blockedScheduled: 1 });
    expect(existsSync(fileOf('unu1aaaa.png'))).toBe(false);
    expect(existsSync(fileOf('sch1aaaa.png'))).toBe(true);
  });

  it('single delete: 409 for a scheduled/draft file, real delete for an unused one', async () => {
    const { service, rows } = setup();
    await expect(service.deleteOne('org1', 'sched', NOW)).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'MEDIA_IN_USE' }),
    });
    expect(existsSync(fileOf('sch1aaaa.png'))).toBe(true);
    await service.deleteOne('org1', 'unused', NOW);
    expect(existsSync(fileOf('unu1aaaa.png'))).toBe(false);
    expect(rows.find((r) => r.id === 'unused')!.deletedAt).toEqual(NOW);
    // deleting again is harmless
    await expect(service.deleteOne('org1', 'unused', NOW)).resolves.toMatchObject({ deleted: false });
  });

  it('a file still being processed cannot be deleted', async () => {
    const { service, rows } = setup();
    rows.find((r) => r.id === 'unused')!.status = 'processing';
    await expect(service.deleteOne('org1', 'unused', NOW)).rejects.toMatchObject({ status: 400 });
    expect(existsSync(fileOf('unu1aaaa.png'))).toBe(true);
  });

  it('single delete is stopped by the just-in-time check too', async () => {
    const { service, repo } = setup();
    repo.blockingReference.mockResolvedValue('scheduled');
    await expect(service.deleteOne('org1', 'unused', NOW)).rejects.toMatchObject({ status: 409 });
    expect(existsSync(fileOf('unu1aaaa.png'))).toBe(true);
  });
});

describe('thumbnail', () => {
  it('shrinks an image to a small jpeg and stores it', async () => {
    const sharp = (await import('sharp')).default;
    mkdirSync(join(dir, '2026', '12'), { recursive: true });
    await sharp({
      create: { width: 2000, height: 1500, channels: 3, background: '#336699' },
    })
      .png()
      .toFile(fileOf('bigbig1.png'));
    const { service } = build({ rows: [], posts: [] });
    const uploadSimple = jest.fn(async () => 'https://app.test/uploads/thumb.jpg');
    const url = await service.makeThumbnail(
      row('m', 'bigbig1.png') as any,
      { uploadSimple } as any
    );
    expect(url).toBe('https://app.test/uploads/thumb.jpg');
    const dataUrl: string = (uploadSimple.mock.calls[0] as any[])[0];
    expect(dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
    const bytes = Buffer.from(dataUrl.split(',')[1], 'base64');
    const meta = await sharp(bytes).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(480);
    expect(bytes.length).toBeLessThan(30 * 1024);
  });

  it('videos get no generated thumbnail (the composer poster is reused)', async () => {
    const { service } = build({ rows: [], posts: [] });
    expect(
      await service.makeThumbnail(row('v', 'film001.mp4') as any, {} as any)
    ).toBeNull();
  });
});
