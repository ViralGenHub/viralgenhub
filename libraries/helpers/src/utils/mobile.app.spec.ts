import {
  isNativeAppUserAgent,
  parseComposeQuery,
  parseMobileMarker,
  safeNextPath,
} from './mobile.app';

describe('isNativeAppUserAgent', () => {
  it('detects the app marker', () => {
    expect(isNativeAppUserAgent('Mozilla/5.0 (iPhone) ViralGenHubApp/1.0.0')).toBe(true);
    expect(isNativeAppUserAgent('Mozilla/5.0 (iPhone) Safari')).toBe(false);
    expect(isNativeAppUserAgent('')).toBe(false);
    expect(isNativeAppUserAgent(undefined)).toBe(false);
    expect(isNativeAppUserAgent(null)).toBe(false);
  });
});

describe('safeNextPath', () => {
  it('keeps relative paths', () => {
    expect(safeNextPath('/launches')).toBe('/launches');
    expect(safeNextPath('/launches?a=1#x')).toBe('/launches?a=1#x');
  });
  it('falls back to "/" for anything else', () => {
    for (const bad of [
      '//evil.test',
      '/\\evil.test',
      'https://evil.test',
      'launches',
      '',
      undefined,
      null,
      123,
      '/ok\nSet-Cookie: x=1',
      '/a\\b',
      '/' + 'a'.repeat(3000),
    ]) {
      expect(safeNextPath(bad as any)).toBe('/');
    }
  });
});

describe('parseMobileMarker', () => {
  it('accepts only login or connect', () => {
    expect(parseMobileMarker('login')).toBe('login');
    expect(parseMobileMarker('connect')).toBe('connect');
    expect(parseMobileMarker('x')).toBeNull();
    expect(parseMobileMarker(undefined)).toBeNull();
  });
});

describe('parseComposeQuery', () => {
  it('needs compose=1', () => {
    expect(parseComposeQuery(new URLSearchParams('text=hi'))).toBeNull();
  });
  it('reads text and media ids, dropping junk and duplicates', () => {
    const q = parseComposeQuery(
      new URLSearchParams('compose=1&text=Hello%20world&media=a1,b2,,a1,bad id,c-3')
    );
    expect(q).toEqual({ text: 'Hello world', media: ['a1', 'b2', 'c-3'] });
  });
  it('works with a plain object and empty values', () => {
    expect(parseComposeQuery({ compose: '1' })).toEqual({ text: '', media: [] });
  });
  it('caps media count and text length', () => {
    const media = Array.from({ length: 30 }, (_, i) => `m${i}`).join(',');
    const q = parseComposeQuery({ compose: '1', media, text: 'x'.repeat(9000) })!;
    expect(q.media).toHaveLength(10);
    expect(q.text).toHaveLength(5000);
  });
});
