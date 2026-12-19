import { buildComposePath, buildSharePayload, buildShareText, extractMediaId, humanUploadError } from '../src/lib/share';
import { shouldLock } from '../src/lib/lock';
import { buildNativeFetchScript } from '../src/lib/injected';

describe('share text', () => {
  it('joins title, text and url without duplicates', () => {
    expect(buildShareText({ text: 'Look https://a.com/x', webUrl: 'https://a.com/x' })).toBe('Look https://a.com/x');
    expect(buildShareText({ text: 'Hi', webUrl: 'https://a.com', meta: { title: 'Title' } })).toBe('Title\nHi\nhttps://a.com');
  });
});

describe('share payload', () => {
  it('keeps images and videos, drops other files', () => {
    const payload = buildSharePayload({
      files: [
        { path: 'file:///a.jpg', mimeType: 'image/jpeg', fileName: 'a.jpg' },
        { path: 'file:///b.pdf', mimeType: 'application/pdf', fileName: 'b.pdf' },
        { path: 'file:///c.mp4', mimeType: 'video/mp4', fileName: 'c.mp4' },
      ],
    });
    expect(payload?.files.map((f) => f.fileName)).toEqual(['a.jpg', 'c.mp4']);
  });
  it('returns null when nothing usable', () => {
    expect(buildSharePayload({ text: '  ', files: [] })).toBeNull();
    expect(buildSharePayload(null)).toBeNull();
  });
});

describe('compose path', () => {
  it('encodes text and joins media ids', () => {
    expect(buildComposePath('Hello & bye', ['a1', 'b2'])).toBe('/launches?compose=1&text=Hello%20%26%20bye&media=a1,b2');
    expect(buildComposePath('', [])).toBe('/launches?compose=1');
    expect(buildComposePath('x', ['ok', 'bad id&'])).toBe('/launches?compose=1&text=x&media=ok');
  });
  it('reads media ids and writes human errors', () => {
    expect(extractMediaId({ id: 'm1' })).toBe('m1');
    expect(extractMediaId({})).toBeNull();
    expect(humanUploadError(413)).toMatch(/library is full/);
    expect(humanUploadError(null, 'Network request failed')).toMatch(/connection/);
  });
});

describe('shouldLock', () => {
  const T = 5 * 60 * 1000;
  it('never locks when disabled', () => {
    expect(shouldLock({ enabled: false, backgroundedAt: 0, coldStart: true }, 10 * T, T)).toBe(false);
  });
  it('locks on cold start', () => {
    expect(shouldLock({ enabled: true, backgroundedAt: null, coldStart: true }, 0, T)).toBe(true);
  });
  it('locks only after the timeout in background', () => {
    const s = { enabled: true, backgroundedAt: 1000, coldStart: false };
    expect(shouldLock(s, 1000 + T - 1, T)).toBe(false);
    expect(shouldLock(s, 1000 + T, T)).toBe(true);
    expect(shouldLock({ ...s, backgroundedAt: null }, 1e12, T)).toBe(false);
  });
});

describe('injected fetch script', () => {
  it('embeds the request as JSON, safely', () => {
    const script = buildNativeFetchScript({ id: 'abc-12345678', url: 'https://x.com/api/user/devices', method: 'POST', body: { token: "a'b</script>" } });
    expect(script).toContain('"id":"abc-12345678"');
    expect(script).toContain("credentials:'include'");
    expect(() => new Function(script)).not.toThrow();
  });
});
