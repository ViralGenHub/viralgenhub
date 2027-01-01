jest.mock('@simplewebauthn/server', () => ({}));
jest.mock('@gitroom/backend/services/auth/providers/providers.manager', () => ({
  AuthProviderManager: class {},
}));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({
  NewsletterService: { register: jest.fn() },
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({
  UsersService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/security/security.service', () => ({
  SecurityService: class {},
}));

import { AuthService } from './auth.service';

const ip = '203.0.113.9';
const ua = 'Mozilla/5.0';

const build = (existing: any = null) => {
  const providerInstance = {
    getToken: jest.fn(async () => 'raw-provider-token'),
    getUser: jest.fn(async (_token: string) => ({
      id: 'g-1',
      email: 'someone@example.test',
      emailVerified: true,
    })),
    postRegistration: jest.fn(async () => undefined),
  };
  const users: any = {
    getUserByProvider: jest.fn(async () => existing),
    getActivatedUserByEmailAnyProvider: jest.fn(async () => existing),
    getUserById: jest.fn(async () => existing),
  };
  const orgs: any = {
    createOrgAndUser: jest.fn(async () => ({
      id: 'org1',
      users: [{ user: { id: 'new1', email: 'someone@example.test' } }],
    })),
    getCount: jest.fn(async () => 1),
  };
  const security: any = {
    getSecondFactors: jest.fn(async () => ({ any: false })),
    isNewDevice: jest.fn(async () => false),
    createSession: jest.fn(async () => undefined),
  };
  const svc = new AuthService(
    users,
    orgs,
    {} as any,
    { getProvider: () => providerInstance } as any,
    security
  );
  const signUp = (provider: string, providerToken: string) =>
    svc.routeAuth(
      provider as any,
      { provider, providerToken, company: 'Acme' } as any,
      ip,
      ua
    );
  const exists = (provider: string) =>
    svc.checkExists(provider, 'code', undefined, 's', 's');
  return { svc, providerInstance, orgs, signUp, exists };
};

describe('AuthService: social sign-in accepts only its own handle', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret';
    delete process.env.NOT_SECURED;
    delete process.env.DISABLE_REGISTRATION;
  });

  it('refuses a provider access token sent by the client', async () => {
    const { signUp, providerInstance, orgs } = build();
    await expect(signUp('GOOGLE', 'raw-provider-token')).rejects.toThrow(
      'Invalid provider token'
    );
    expect(providerInstance.getUser).not.toHaveBeenCalled();
    expect(orgs.createOrgAndUser).not.toHaveBeenCalled();
  });

  it('hands the client a handle, never the provider token', async () => {
    const { exists } = build();
    const { token } = await exists('GOOGLE');
    expect(token).toHaveLength(64);
    expect(token).not.toContain('raw-provider-token');
  });

  it('registers with the handle and passes the real token to the provider', async () => {
    const { exists, signUp, providerInstance } = build();
    const { token } = await exists('GOOGLE');
    const outcome = await signUp('GOOGLE', token!);
    expect(outcome.jwt).toBeDefined();
    expect(providerInstance.getUser).toHaveBeenLastCalledWith(
      'raw-provider-token'
    );
    expect(providerInstance.postRegistration).toHaveBeenCalledWith(
      'raw-provider-token',
      'org1'
    );
  });

  it('works once', async () => {
    const { exists, signUp } = build();
    const { token } = await exists('GOOGLE');
    await signUp('GOOGLE', token!);
    await expect(signUp('GOOGLE', token!)).rejects.toThrow(
      'Invalid provider token'
    );
  });

  it('is bound to the provider that issued it', async () => {
    const { exists, signUp } = build();
    const { token } = await exists('GOOGLE');
    await expect(signUp('GITHUB', token!)).rejects.toThrow(
      'Invalid provider token'
    );
  });

  it('refuses a provider identity without an id', async () => {
    const { exists, providerInstance } = build();
    providerInstance.getUser.mockResolvedValueOnce({ id: '', email: '' } as any);
    await expect(exists('WALLET')).rejects.toThrow('Invalid user');
  });
});

describe('AuthService: social sign-in state check', () => {
  const callback = 'https://app.example.test/api/auth/oauth-mobile-callback';
  beforeAll(() => {
    process.env.NEXT_PUBLIC_BACKEND_URL = 'https://app.example.test/api';
    delete process.env.NOT_SECURED;
  });

  const withoutState = (redirectUri?: string) => {
    const { svc } = build();
    return svc.checkExists('GOOGLE', 'code', redirectUri, undefined, undefined);
  };

  it('is skipped for the mobile callback of this server', async () => {
    await expect(withoutState(callback)).resolves.toBeDefined();
  });

  it.each([
    undefined,
    'x',
    'https://elsewhere.example/auth/oauth-mobile-callback',
    `${callback}?x=1`,
  ])('applies with redirect_uri %s', async (redirectUri) => {
    await expect(withoutState(redirectUri)).rejects.toThrow('Invalid state');
  });
});
