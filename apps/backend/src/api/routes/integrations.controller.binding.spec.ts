import 'reflect-metadata';
jest.mock('@gitroom/backend/services/auth/auth.middleware', () => ({ connectBrowser: () => 'this-browser' }));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: { set: jest.fn(), get: jest.fn() } }));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {}, stripSecretKeys: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/user/org.from.request', () => ({ GetOrgFromRequest: () => () => undefined }));
jest.mock('@gitroom/nestjs-libraries/dtos/integrations/integration.function.dto', () => ({ IntegrationFunctionDto: class {} }));
jest.mock('@gitroom/backend/services/auth/permissions/permissions.ability', () => ({ CheckPolicies: () => () => undefined }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing', () => ({ pricing: {} }));
jest.mock('@gitroom/nestjs-libraries/user/user.from.request', () => ({ GetUserFromRequest: () => () => undefined }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
jest.mock('@gitroom/nestjs-libraries/dtos/integrations/integration.time.dto', () => ({ IntegrationTimeDto: class {} }));
jest.mock('@gitroom/nestjs-libraries/dtos/integrations/integration.name.dto', () => ({ IntegrationNameDto: class {} }));
jest.mock('@gitroom/nestjs-libraries/dtos/integrations/customer.name.dto', () => ({ CustomerNameDto: class {} }));
jest.mock('@gitroom/nestjs-libraries/dtos/plugs/plug.dto', () => ({ PlugDto: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/social.abstract', () => ({ Disconnect: class {}, RefreshToken: class {} }));
jest.mock('@gitroom/helpers/utils/timer', () => ({ timer: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/social/telegram.provider', () => ({ TelegramProvider: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/social/moltbook.provider', () => ({ MoltbookProvider: class {} }));
jest.mock('@gitroom/backend/services/auth/permissions/permission.exception.class', () => ({ AuthorizationActions: class {}, Sections: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/early-access/early.access.service', () => ({ EarlyAccessService: class {} }));
jest.mock('@gitroom/nestjs-libraries/dtos/integrations/early.access.dto', () => ({ EarlyAccessRequestDto: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));

import { IntegrationsController } from './integrations.controller';
const { ioRedis } = require('@gitroom/nestjs-libraries/redis/redis.service');

describe('starting a channel connection', () => {
  it('stores the browser that asked with the state', async () => {
    const manager: any = {
      getAllowedSocialsIntegrations: () => ['x'],
      isAvailableTo: () => true,
      getMigrationTarget: () => undefined,
      getSocialIntegration: () => ({
        generateAuthUrl: async () => ({
          url: 'https://x.example/auth',
          state: 's1',
          codeVerifier: 'v',
        }),
      }),
    };
    const controller = new (IntegrationsController as any)(
      manager,
      {},
      {},
      { approvedProviders: async () => [] }
    );
    // the constructor order is not what this test is about
    Object.assign(controller, {
      _integrationManager: manager,
      _earlyAccessService: { approvedProviders: async () => [] },
    });

    await controller.getIntegrationUrl(
      'x',
      undefined,
      undefined,
      undefined,
      undefined,
      { id: 'org1' },
      { cookies: {} },
      {}
    );

    expect(ioRedis.set).toHaveBeenCalledWith(
      'browser:s1',
      'this-browser',
      'EX',
      3600
    );
  });
});
