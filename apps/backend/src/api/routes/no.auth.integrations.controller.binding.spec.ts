import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => {
  const data = new Map<string, string>();
  return {
    ioRedis: {
      data,
      get: jest.fn(async (k: string) => data.get(k)),
      set: jest.fn(async (k: string, v: string) => data.set(k, v)),
      del: jest.fn(async (k: string) => data.delete(k)),
    },
  };
});
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  () => ({ IntegrationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({
  RefreshIntegrationService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/early-access/early.access.service',
  () => ({ EarlyAccessService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/integrations/social.abstract', () => ({
  NotEnoughScopes: class extends Error {},
}));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.missing.scopes', () => ({
  NotEnoughScopesFilter: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher', () => ({
  getSsrfSafeDispatcher: jest.fn(),
}));
jest.mock(
  '@gitroom/backend/services/auth/permissions/permissions.ability',
  () => ({ CheckPolicies: () => () => undefined })
);
jest.mock('@gitroom/helpers/auth/auth.service', () => ({
  AuthService: {},
}));

import { NoAuthIntegrationsController } from './no.auth.integrations.controller';
const { ioRedis } = require('@gitroom/nestjs-libraries/redis/redis.service');

const build = () => {
  const authenticate = jest.fn(async () => 'stop here');
  const manager: any = {
    getAllowedSocialsIntegrations: () => ['x'],
    getSocialIntegration: () => ({ name: 'X', authenticate }),
    isAvailableTo: () => true,
  };
  const controller = new NoAuthIntegrationsController(
    manager,
    {} as any,
    {} as any,
    { getOrgById: async () => ({ id: 'org1', name: 'Acme' }) } as any,
    { approvedProviders: async () => [] } as any
  );
  const connect = (cookie?: string, confirmed?: boolean) =>
    controller.connectSocialMedia(
      'x',
      { state: 's', code: 'c', timezone: '0', confirmed } as any,
      { cookies: cookie ? { connect: cookie } : {} } as any
    );
  return { connect, authenticate };
};

describe('a channel connection is bound to the browser that started it', () => {
  beforeEach(() => {
    delete process.env.NOT_SECURED;
    ioRedis.data.clear();
    ioRedis.data.set('login:s', 'verifier');
    ioRedis.data.set('organization:s', 'org1');
    ioRedis.data.set('browser:s', 'mine');
  });

  it.each([undefined, 'someone-else'])(
    'asks first in another browser (cookie %s), using nothing up',
    async (cookie) => {
      const { connect, authenticate } = build();
      await expect(connect(cookie)).rejects.toMatchObject({
        status: 428,
        response: { confirm: { platform: 'X', workspace: 'Acme' } },
      });
      expect(authenticate).not.toHaveBeenCalled();
      expect(ioRedis.data.get('login:s')).toBe('verifier');
    }
  );

  it('asks for a connection started without a browser (public API)', async () => {
    ioRedis.data.delete('browser:s');
    const { connect } = build();
    await expect(connect()).rejects.toMatchObject({ status: 428 });
  });

  it.each([
    ['mine', undefined],
    [undefined, true],
  ])('goes on with cookie %s, confirmed %s', async (cookie, confirmed) => {
    const { connect, authenticate } = build();
    // the fake provider refuses, which is after the check
    await expect(connect(cookie, confirmed)).rejects.toThrow('stop here');
    expect(authenticate).toHaveBeenCalled();
  });
});
