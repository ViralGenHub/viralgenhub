// The heavy imports of the controller are not what is under test; nothing here
// connects to anything.
jest.mock('@gitroom/backend/services/auth/permissions/permissions.ability', () => ({
  CheckPolicies: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: { set: jest.fn(), get: jest.fn(), del: jest.fn() },
}));
jest.mock('@gitroom/nestjs-libraries/upload/multer.stream.engine', () => ({
  streamUploadOptions: () => ({}),
}));
jest.mock('@gitroom/nestjs-libraries/upload/r2.uploader', () => ({}));
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.service', () => ({ AdminStatsService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/clipping/clipping.service', () => ({ ClippingService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/early-access/early.access.service', () => ({ EarlyAccessService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({ MediaService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/chat/validation.schemas.helper', () => ({ getValidationSchemas: () => ({}) }));
jest.mock('@gitroom/backend/services/auth/super.admin.guard', () => ({ SuperAdminGuard: class {} }));
jest.mock('@sentry/nestjs', () => ({ metrics: { count: jest.fn() } }), {
  virtual: true,
});

import { PublicIntegrationsController } from './public.integrations.controller';

const org: any = { id: 'org1' };

const build = (firstCommentUnsupported: boolean) => {
  const posts: any = {
    mapTypeToPost: jest.fn(async (b: any) => b),
    validatePosts: jest.fn().mockResolvedValue([
      {
        id: 'i1',
        identifier: 'tiktok',
        name: 'Shop',
        firstCommentUnsupported,
        valid: true,
        settingsError: '',
        errors: true,
        emptyContent: false,
        tooLong: false,
      },
    ]),
    checkPlanPostsLimits: jest.fn(),
    createPost: jest.fn().mockResolvedValue([{ postId: 'p1' }]),
  };
  const idempotency: any = {
    run: async (_o: string, _k: string, fn: () => Promise<any>) => ({
      result: await fn(),
      replayed: false,
    }),
  };
  const none = {} as any;
  const controller = new PublicIntegrationsController(
    none, posts, none, none, none, none, none, none, none, none, none, none,
    idempotency
  );
  return { controller, posts };
};

const body = (type: string) => ({
  type,
  posts: [
    { integration: { id: 'i1' }, value: [{ content: 'a' }, { content: 'b' }] },
  ],
});

describe('POST /public/v1/posts with a first comment', () => {
  it.each(['schedule', 'now', 'draft'])(
    'refuses it with a documented code where it is not available (%s)',
    async (type) => {
      const { controller, posts } = build(true);
      const err: any = await controller
        .createPost(org, body(type))
        .catch((e) => e);
      expect(err.getStatus()).toBe(400);
      expect(err.getResponse()).toMatchObject({
        provider: 'tiktok',
        code: 'FIRST_COMMENT_NOT_AVAILABLE',
      });
      expect(posts.createPost).not.toHaveBeenCalled();
    }
  );

  it('creates the post where it is available', async () => {
    const { controller, posts } = build(false);
    await controller.createPost(org, body('schedule'));
    expect(posts.createPost).toHaveBeenCalledTimes(1);
  });
});
