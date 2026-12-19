import { parseBridgeMessage } from '../src/lib/bridge';

const msg = (o: unknown) => JSON.stringify(o);

describe('parseBridgeMessage', () => {
  it('accepts oauth-login for the four providers in any case, normalised to upper case', () => {
    expect(parseBridgeMessage(msg({ type: 'oauth-login', provider: 'Google' }))).toEqual({ type: 'oauth-login', provider: 'GOOGLE' });
    expect(parseBridgeMessage(msg({ type: 'oauth-login', provider: 'apple' }))).toEqual({ type: 'oauth-login', provider: 'APPLE' });
    expect(parseBridgeMessage(msg({ type: 'oauth-login', provider: 'GITHUB' }))).toEqual({ type: 'oauth-login', provider: 'GITHUB' });
    expect(parseBridgeMessage(msg({ type: 'oauth-login', provider: 'generic' }))).toEqual({ type: 'oauth-login', provider: 'GENERIC' });
  });
  it('rejects odd providers', () => {
    expect(parseBridgeMessage(msg({ type: 'oauth-login', provider: 'x y' }))).toBeNull();
    expect(parseBridgeMessage(msg({ type: 'oauth-login', provider: 'facebook' }))).toBeNull();
    expect(parseBridgeMessage(msg({ type: 'oauth-login' }))).toBeNull();
  });
  it('accepts connect-channel only with the /mobile/connect prefix', () => {
    const ok = '/mobile/connect?start=%2Fintegrations%2Fsocial%2Fx';
    expect(parseBridgeMessage(msg({ type: 'connect-channel', path: ok }))).toEqual({ type: 'connect-channel', path: ok });
    expect(parseBridgeMessage(msg({ type: 'connect-channel', path: '/integrations/social/x' }))).toBeNull();
    expect(parseBridgeMessage(msg({ type: 'connect-channel', path: '/mobile/connect?start=%2Fsettings' }))).toBeNull();
    expect(parseBridgeMessage(msg({ type: 'connect-channel', path: '//evil.com' }))).toBeNull();
    expect(parseBridgeMessage(msg({ type: 'connect-channel', path: 'https://evil.com' }))).toBeNull();
  });
  it('rejects unknown types, bad JSON, non-strings', () => {
    expect(parseBridgeMessage(msg({ type: 'eval', code: '1' }))).toBeNull();
    expect(parseBridgeMessage('not json')).toBeNull();
    expect(parseBridgeMessage(msg([1]))).toBeNull();
    expect(parseBridgeMessage({ type: 'oauth-login' })).toBeNull();
    expect(parseBridgeMessage('x'.repeat(30000))).toBeNull();
  });
  it('accepts native-result with a valid id and location with a safe path', () => {
    expect(parseBridgeMessage(msg({ type: 'native-result', id: 'abcd-1234-ef', ok: true, status: 200, body: { code: 'z' } }))).toMatchObject({ type: 'native-result', ok: true });
    expect(parseBridgeMessage(msg({ type: 'native-result', id: '!', ok: true }))).toBeNull();
    expect(parseBridgeMessage(msg({ type: 'location', path: '/ideas' }))).toEqual({ type: 'location', path: '/ideas' });
    expect(parseBridgeMessage(msg({ type: 'location', path: '//x' }))).toBeNull();
  });
});
