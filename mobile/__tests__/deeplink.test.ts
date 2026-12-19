import { notificationTargetPath, parseAuthResult, parseDeepLink } from '../src/lib/deeplink';
import {
  buildConnectUrl, buildLoginUrl, buildRedeemUrl, CONNECT_HANDOFF_BODY, extractHandoffCode, isConnectPath,
} from '../src/lib/handoff';

const BASE = 'https://app.viralgenhub.com';
const API = 'https://app.viralgenhub.com/api';

describe('parseDeepLink (links from outside the app)', () => {
  it('ignores viralgenhub://auth in every form: a code never arrives this way', () => {
    expect(parseDeepLink('viralgenhub://auth?code=abcDEF123456')).toBeNull();
    expect(parseDeepLink('VIRALGENHUB://AUTH?code=abcDEF123456')).toBeNull();
    expect(parseDeepLink('viralgenhub://auth')).toBeNull();
  });
  it('parses return paths and falls back to /launches', () => {
    expect(parseDeepLink('viralgenhub://return?path=%2Flaunches%3Fx%3D1')).toEqual({ kind: 'return', path: '/launches?x=1' });
    expect(parseDeepLink('viralgenhub://return?path=//evil.com')).toEqual({ kind: 'return', path: '/launches' });
    expect(parseDeepLink('viralgenhub://return')).toEqual({ kind: 'return', path: '/launches' });
  });
  it('ignores https links and other hosts', () => {
    expect(parseDeepLink('https://app.viralgenhub.com/analytics?a=1')).toBeNull();
    expect(parseDeepLink('viralgenhub://other')).toBeNull();
    expect(parseDeepLink(null)).toBeNull();
  });
});

describe('parseAuthResult (the auth session result only)', () => {
  it('reads a valid code', () => {
    expect(parseAuthResult('viralgenhub://auth?code=abcDEF123456')).toBe('abcDEF123456');
  });
  it('rejects bad codes and other hosts', () => {
    expect(parseAuthResult('viralgenhub://auth?code=')).toBeNull();
    expect(parseAuthResult('viralgenhub://auth?code=a b<script>')).toBeNull();
    expect(parseAuthResult('viralgenhub://auth')).toBeNull();
    expect(parseAuthResult('viralgenhub://return?code=abcDEF123456')).toBeNull();
    expect(parseAuthResult(undefined)).toBeNull();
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
  it('builds the login url with challenge and provider', () => {
    expect(buildLoginUrl(BASE, 'abc_DEF-123', 'GOOGLE')).toBe(
      'https://app.viralgenhub.com/auth?mobile=login&challenge=abc_DEF-123&via=GOOGLE'
    );
  });
  it('builds the redeem url with code, verifier and next', () => {
    expect(buildRedeemUrl(API, 'a b', 'ver_1-x', '/launches')).toBe(
      'https://app.viralgenhub.com/api/auth/mobile/redeem?code=a%20b&verifier=ver_1-x&next=%2Flaunches'
    );
    expect(buildRedeemUrl(API, 'c', 'v', '//evil')).toContain('next=%2F');
  });
  it('builds the connect url on the web page, with no verifier or mobile=connect', () => {
    const path = '/mobile/connect?start=%2Fintegrations%2Fsocial%2Fx';
    const url = buildConnectUrl(BASE, 'c1', path);
    expect(url).toBe(
      'https://app.viralgenhub.com/mobile/continue?code=c1&next=' + encodeURIComponent(path)
    );
    expect(url).not.toMatch(/verifier|mobile=connect|redeem/);
  });
  it('only accepts connect paths with the exact prefix', () => {
    expect(isConnectPath('/mobile/connect?start=%2Fintegrations%2Fsocial%2Fx')).toBe(true);
    expect(isConnectPath('/mobile/connect?start=%2Fsettings')).toBe(false);
    expect(isConnectPath('/mobile/connect?start=%2Fintegrations%2Fsocial')).toBe(false);
    expect(isConnectPath('/launches')).toBe(false);
    expect(isConnectPath('//evil.com/mobile/connect?start=%2Fintegrations%2Fsocial%2Fx')).toBe(false);
    expect(buildConnectUrl(BASE, 'c', '/x?y=1')).toBeNull();
    expect(buildConnectUrl(BASE, 'c', 'http://evil')).toBeNull();
  });
  it('uses the connect handoff body and reads the code', () => {
    expect(CONNECT_HANDOFF_BODY).toEqual({ purpose: 'connect' });
    expect(extractHandoffCode({ code: 'zz' })).toBe('zz');
    expect(extractHandoffCode({})).toBeNull();
  });
});
