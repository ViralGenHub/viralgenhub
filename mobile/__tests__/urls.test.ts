import {
  isInternalUrl, isSafeRelativePath, isTrustedOrigin, tabForPath, toAbsoluteUrl, toRelativePath, isAuthPath,
} from '../src/lib/urls';

const BASE = 'https://app.viralgenhub.com';

describe('isSafeRelativePath', () => {
  it.each(['/', '/launches', '/launches?compose=1&text=a%20b', '/settings?tab=global_settings'])('accepts %s', (p) => {
    expect(isSafeRelativePath(p)).toBe(true);
  });
  it.each(['', 'launches', '//evil.com', '/\\evil.com', 'https://evil.com', '/a\nb', '/a\\b', null, 5, undefined])('rejects %p', (p) => {
    expect(isSafeRelativePath(p)).toBe(false);
  });
});

describe('isInternalUrl', () => {
  it('keeps the base host inside', () => {
    expect(isInternalUrl('https://app.viralgenhub.com/launches', BASE)).toBe(true);
    expect(isInternalUrl('https://APP.viralgenhub.com/x?y=1', BASE)).toBe(true);
  });
  it('sends other hosts out', () => {
    expect(isInternalUrl('https://accounts.google.com/o/oauth2', BASE)).toBe(false);
    expect(isInternalUrl('https://app.viralgenhub.com.evil.com/', BASE)).toBe(false);
    expect(isInternalUrl('https://app.viralgenhub.com@evil.com/', BASE)).toBe(false);
    expect(isInternalUrl('mailto:a@b.com', BASE)).toBe(false);
    expect(isInternalUrl('viralgenhub://auth?code=x', BASE)).toBe(false);
  });
});

describe('path helpers', () => {
  it('converts both ways', () => {
    expect(toAbsoluteUrl('/launches', BASE)).toBe('https://app.viralgenhub.com/launches');
    expect(toAbsoluteUrl('//evil.com', BASE)).toBeNull();
    expect(toRelativePath('https://app.viralgenhub.com/ideas?a=1', BASE)).toBe('/ideas?a=1');
    expect(toRelativePath('https://app.viralgenhub.com', BASE)).toBe('/');
    expect(toRelativePath('https://other.com/ideas', BASE)).toBeNull();
  });
  it('finds the tab', () => {
    expect(tabForPath('/launches?week=2')).toBe('calendar');
    expect(tabForPath('/ideas')).toBe('ideas');
    expect(tabForPath('/analytics/x')).toBe('analytics');
    expect(tabForPath('/settings')).toBeNull();
    expect(tabForPath('/launches-old')).toBeNull();
  });
  it('detects auth pages', () => {
    expect(isAuthPath('/auth/login')).toBe(true);
    expect(isAuthPath('/auth?mobile=login')).toBe(true);
    expect(isAuthPath('/authors')).toBe(false);
    expect(isAuthPath('/launches')).toBe(false);
  });
});

describe('isTrustedOrigin (bridge message origin)', () => {
  it('accepts https pages on the base host only', () => {
    expect(isTrustedOrigin('https://app.viralgenhub.com/launches', BASE)).toBe(true);
    expect(isTrustedOrigin('https://app.viralgenhub.com', BASE)).toBe(true);
  });
  it('drops everything else', () => {
    expect(isTrustedOrigin('http://app.viralgenhub.com/launches', BASE)).toBe(false);
    expect(isTrustedOrigin('https://accounts.google.com/x', BASE)).toBe(false);
    expect(isTrustedOrigin('https://app.viralgenhub.com.evil.com/', BASE)).toBe(false);
    expect(isTrustedOrigin('https://app.viralgenhub.com@evil.com/', BASE)).toBe(false);
    expect(isTrustedOrigin('about:blank', BASE)).toBe(false);
    expect(isTrustedOrigin('viralgenhub://auth', BASE)).toBe(false);
    expect(isTrustedOrigin(undefined, BASE)).toBe(false);
    expect(isTrustedOrigin('', BASE)).toBe(false);
  });
});
