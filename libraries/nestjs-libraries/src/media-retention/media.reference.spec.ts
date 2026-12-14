import {
  classifyMedia,
  fileKeysIn,
  hasExpiredMedia,
  isExpired,
  isPublishedOlderThan,
  markPostImageExpired,
  mediaKey,
  PostRef,
  ReferenceIndex,
} from './media.reference';
import { DAY_MS } from './media.retention.config';

const NOW = new Date('2026-12-11T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY_MS);

const post = (over: Partial<PostRef> & { id: string }): PostRef => ({
  state: 'PUBLISHED',
  image: null,
  content: '',
  updatedAt: daysAgo(40),
  publishDate: daysAgo(40),
  intervalInDays: null,
  ...over,
});
const img = (...paths: string[]) =>
  JSON.stringify(paths.map((path, i) => ({ id: `i${i}`, path })));
const media = (id: string, path: string) => ({
  id,
  path,
  fileSize: 1000,
  createdAt: daysAgo(100),
});

describe('mediaKey / fileKeysIn', () => {
  it('uses the bare lower-cased file name, ignoring host, folders and query', () => {
    expect(mediaKey('https://media.viralgenhub.com/AbC123xyz.PNG?x=1')).toBe(
      'abc123xyz.png'
    );
    expect(mediaKey('https://app.example.com/uploads/2026/12/11/ab12cd.mp4')).toBe(
      'ab12cd.mp4'
    );
    expect(mediaKey('')).toBe('');
    expect(mediaKey(null)).toBe('');
  });

  it('finds file names inside JSON and HTML text', () => {
    const keys = fileKeysIn(
      `[{"id":"1","path":"https://m.x.com/aaaaaa1.png"}] <img src="https://m.x.com/2026/bbbbbb2.jpg">`
    );
    expect([...keys].sort()).toEqual(['aaaaaa1.png', 'bbbbbb2.jpg']);
  });
});

describe('reference index and classification', () => {
  it('a file used by a queued, draft or recurring post is scheduled (never touched)', () => {
    for (const p of [
      post({ id: 'q', state: 'QUEUE', image: img('https://m/file01.png') }),
      post({ id: 'd', state: 'DRAFT', image: img('https://m/file01.png') }),
      post({
        id: 'r',
        state: 'PUBLISHED',
        intervalInDays: 7,
        image: img('https://m/file01.png'),
      }),
    ]) {
      const index = new ReferenceIndex();
      index.addPost(p);
      const c = classifyMedia(media('m1', 'https://other.host/file01.png'), index);
      expect(c.kind).toBe('scheduled');
      expect(isExpired(c, NOW)).toBe(false);
    }
  });

  it('a published use plus a still-queued use keeps the file (scheduled wins)', () => {
    const index = new ReferenceIndex();
    index.addPost(post({ id: 'a', image: img('https://m/file02.png') }));
    index.addPost(
      post({ id: 'b', state: 'QUEUE', image: img('https://m/file02.png') })
    );
    expect(classifyMedia(media('m', 'https://m/file02.png'), index).kind).toBe(
      'scheduled'
    );
  });

  it('expires 30 days after the LAST published use, not the first', () => {
    const index = new ReferenceIndex();
    index.addPost(
      post({
        id: 'old',
        image: img('https://m/file03.png'),
        updatedAt: daysAgo(60),
        publishDate: daysAgo(60),
      })
    );
    index.addPost(
      post({
        id: 'recent',
        image: img('https://m/file03.png'),
        updatedAt: daysAgo(10),
        publishDate: daysAgo(10),
      })
    );
    const c = classifyMedia(media('m', 'https://m/file03.png'), index);
    expect(c.kind).toBe('published');
    expect(c.lastUse).toEqual(daysAgo(10));
    expect(isExpired(c, NOW)).toBe(false);
    // 20 days later the last use is 30 days old
    expect(isExpired(c, new Date(NOW.getTime() + 20 * DAY_MS))).toBe(true);
    expect(isExpired(c, new Date(NOW.getTime() + 19 * DAY_MS))).toBe(false);
  });

  it('a failed (ERROR) post counts as a finished use on the same clock', () => {
    const index = new ReferenceIndex();
    index.addPost(
      post({ id: 'e', state: 'ERROR', image: img('https://m/file04.png') })
    );
    const c = classifyMedia(media('m', 'https://m/file04.png'), index);
    expect(c.kind).toBe('published');
    expect(isExpired(c, NOW)).toBe(true);
  });

  it('templates, signatures and picture/clip ids protect a file as "other"', () => {
    const index = new ReferenceIndex();
    index.addOtherText('{"value":[{"image":[{"path":"https://m/file05.png"}]}]}');
    index.protectMediaId('logo-media');
    expect(classifyMedia(media('m5', 'https://m/file05.png'), index).kind).toBe(
      'other'
    );
    expect(classifyMedia(media('logo-media', 'https://m/zzzzzz9.png'), index).kind).toBe(
      'other'
    );
  });

  it('a file nothing mentions is unused, never "expired"', () => {
    const c = classifyMedia(media('m', 'https://m/file06.png'), new ReferenceIndex());
    expect(c.kind).toBe('unused');
    expect(isExpired(c, NOW)).toBe(false);
  });

  it('mentions in post content (an <img>) count as uses', () => {
    const index = new ReferenceIndex();
    index.addPost(
      post({
        id: 'c',
        state: 'DRAFT',
        content: '<p><img src="https://m/file07.png"></p>',
      })
    );
    expect(classifyMedia(media('m', 'https://m/file07.png'), index).kind).toBe(
      'scheduled'
    );
  });

  it('"older than 7 days" is measured from the last published use', () => {
    const index = new ReferenceIndex();
    index.addPost(
      post({
        id: 'p',
        image: img('https://m/file08.png'),
        updatedAt: daysAgo(8),
        publishDate: daysAgo(8),
      })
    );
    index.addPost(
      post({
        id: 'p2',
        image: img('https://m/file09.png'),
        updatedAt: daysAgo(3),
        publishDate: daysAgo(3),
      })
    );
    const a = classifyMedia(media('a', 'https://m/file08.png'), index);
    const b = classifyMedia(media('b', 'https://m/file09.png'), index);
    expect(isPublishedOlderThan(a, NOW, 7)).toBe(true);
    expect(isPublishedOlderThan(b, NOW, 7)).toBe(false);
  });
});

describe('markPostImageExpired / hasExpiredMedia', () => {
  const json = JSON.stringify([
    { id: '1', path: 'https://m/file10.png', alt: 'a' },
    { id: '2', path: 'https://m/file11.png' },
  ]);

  it('points only the matching item at its thumbnail and flags it', () => {
    const out = markPostImageExpired(json, 'file10.png', 'https://m/thumb.jpg', 'expired');
    expect(out.changed).toBe(true);
    const items = JSON.parse(out.json!);
    expect(items[0]).toMatchObject({
      path: 'https://m/thumb.jpg',
      thumbnail: 'https://m/thumb.jpg',
      expired: 'expired',
      expiredPath: 'https://m/file10.png',
      alt: 'a',
    });
    expect(items[1]).toEqual({ id: '2', path: 'https://m/file11.png' });
  });

  it('flags without changing the path when no thumbnail exists (video)', () => {
    const items = JSON.parse(
      markPostImageExpired(json, 'file11.png', null, 'removed').json!
    );
    expect(items[1]).toMatchObject({
      path: 'https://m/file11.png',
      expired: 'removed',
    });
  });

  it('leaves bad JSON and non-matches alone', () => {
    expect(markPostImageExpired('{oops', 'x.png', null, 'expired').changed).toBe(false);
    expect(markPostImageExpired(json, 'nope.png', null, 'expired').changed).toBe(false);
    expect(markPostImageExpired(null, 'x.png', null, 'expired').json).toBeNull();
  });

  it('hasExpiredMedia detects a flagged item', () => {
    expect(hasExpiredMedia([{ id: '1', path: 'p', expired: 'expired' }])).toBe(true);
    expect(hasExpiredMedia([{ id: '1', path: 'p' }])).toBe(false);
    expect(hasExpiredMedia(undefined)).toBe(false);
  });
});
