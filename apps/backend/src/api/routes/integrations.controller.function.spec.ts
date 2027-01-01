import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));
jest.mock(
  '@gitroom/nestjs-libraries/integrations/integration.manager',
  () => ({ IntegrationManager: class {}, stripSecretKeys: (v: any) => v })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  () => ({ IntegrationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/posts/posts.service',
  () => ({ PostsService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/integrations/refresh.integration.service',
  () => ({ RefreshIntegrationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/early-access/early.access.service',
  () => ({ EarlyAccessService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/integrations/social/telegram.provider',
  () => ({ TelegramProvider: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/integrations/social/moltbook.provider',
  () => ({ MoltbookProvider: class {} })
);
jest.mock(
  '@gitroom/backend/services/auth/permissions/permissions.ability',
  () => ({ CheckPolicies: () => () => undefined })
);
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: {},
}));

import { RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { IntegrationsController } from './integrations.controller';

describe('IntegrationsController /function', () => {
  it('renews the token once, not for ever, when it is still refused', async () => {
    const companies = jest
      .fn()
      .mockRejectedValue(new RefreshToken('whop', '{}', '{}'));
    const refresh = jest.fn().mockResolvedValue({ accessToken: 'new' });
    const controller = new IntegrationsController(
      {
        getSocialIntegration: () => ({ companies }),
        isPublicFunction: () => true,
      } as any,
      {
        getIntegrationById: async () => ({
          providerIdentifier: 'whop',
          token: 't',
          internalId: 'i',
        }),
      } as any,
      {} as any,
      { refresh } as any,
      {} as any
    );

    await expect(
      controller.functionIntegration(
        { id: 'o' } as any,
        { id: 'c', name: 'companies', data: {} } as any
      )
    ).resolves.toBe(false);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(companies).toHaveBeenCalledTimes(2);
  });
});
