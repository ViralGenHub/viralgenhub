import {
  buildConnectPath,
  parseConnectStart,
  returnToAppUrl,
} from './connect.path';

describe('connect path', () => {
  it('round-trips a connect start', () => {
    const api = '/integrations/social/x?onboarding=true';
    const path = buildConnectPath(api);
    expect(path.startsWith('/mobile/connect?start=')).toBe(true);
    const start = new URL(path, 'https://app.test').searchParams.get('start');
    expect(parseConnectStart(start)).toBe(api);
  });

  it('allows a refresh start with an id', () => {
    expect(parseConnectStart('/integrations/social/linkedin?refresh=abc123')).toBe(
      '/integrations/social/linkedin?refresh=abc123'
    );
  });

  it('refuses anything that is not the connect-start api', () => {
    for (const bad of [
      null,
      '',
      'https://evil.test/integrations/social/x',
      '//evil.test',
      '/user/self',
      '/integrations/social//evil.test',
      '/integrations/social/x/../../user',
      '/integrations/social/x\\y',
      '/integrations/social/',
      '/integrations/social/x\n',
    ]) {
      expect(parseConnectStart(bad as any)).toBeNull();
    }
  });
});

describe('returnToAppUrl', () => {
  it('builds the app links the contract names', () => {
    expect(returnToAppUrl('login', 'a-b_c')).toBe('viralgenhub://auth?code=a-b_c');
    expect(returnToAppUrl('connect')).toBe('viralgenhub://return?path=/launches');
  });
});
