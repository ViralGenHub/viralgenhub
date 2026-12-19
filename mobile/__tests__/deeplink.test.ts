import { parseDeepLink, notificationTargetPath } from '../src/lib/deeplink';
import { buildConnectUrl, buildLoginUrl, buildRedeemUrl, extractHandoffCode } from '../src/lib/handoff';

const BASE = 'https://app.viralgenhub.com';

describe('parseDeepLink', () => {
  it('parses auth codes', () => {
    expect(parseDeepLink('viralgenhub://auth?code=abcDEF123456', BASE)).toEqual({ kind: 'auth', code: 'abcDEF123456' });
    expect(parseDeepLink('viralgenhub://auth?code=', BASE)).toBeNull();
    expect(parseDeepLink('viralgenhub://auth?code=a b<script>', BASE)).toBeNull();
    expect(parseDeepLink('viralgenhub://auth', BASE)).toBeNull();
  });
  it('parses return paths and falls back to /launches', () => {
    expect(parseDeepLink('viralgenhub://return?path=%2Flaunches%3Fx%3D1', BASE)).toEqual({ kind: 'return', path: '/launches?x=1' });
    expect(parseDeepLink('viralgenhub://return?path=//evil.com', BASE)).toEqual({ kind: 'return', path: '/launches' });
    expect(parseDeepLink('viralgenhub://return', BASE)).toEqual({ kind: 'return', path: '/launches' });
  });
  it('opens https links on the base host only', () => {
    expect(parseDeepLink('https://app.viralgenhub.com/analytics?a=1', BASE)).toEqual({ kind: 'open', path: '/analytics?a=1' });
    expect(parseDeepLink('https://evil.com/analytics', BASE)).toBeNull();
    expect(parseDeepLink('viralgenhub://other', BASE)).toBeNull();
    expect(parseDeepLink(null, BASE)).toBeNull();
  });
});

describe('notificationTargetPath', () => {
  it('only allows relative paths', () => {
    expect(notificationTargetPath({ url: '/launches?post=1' })).toBe('/launches?post=1');
    expect(notificationTargetPath({ url: 'https://evil.com' })).toBeNull();
    expect(notificationTargetPath({ url: '//evil.com' })).toBeNull();
    expect(notificationTargetPath(null)).toBeNull();
  });
});

describe('handoff urls', () => {
  const API = 'https://app.viralgenhub.com/api';
  it('builds them', () => {
    expect(buildLoginUrl(BASE)).toBe('https://app.viralgenhub.com/auth?mobile=login');
    expect(buildRedeemUrl(API, 'a b', '/launches')).toBe('https://app.viralgenhub.com/api/auth/mobile/redeem?code=a%20b&next=%2Flaunches');
    expect(buildRedeemUrl(API, 'c', '//evil')).toContain('next=%2F');
    expect(buildConnectUrl(API, 'c', '/x?y=1')).toBe('https://app.viralgenhub.com/api/auth/mobile/redeem?code=c&next=%2Fx%3Fy%3D1&mobile=connect');
    expect(buildConnectUrl(API, 'c', 'http://evil')).toBeNull();
    expect(extractHandoffCode({ code: 'zz' })).toBe('zz');
    expect(extractHandoffCode({})).toBeNull();
  });
});
