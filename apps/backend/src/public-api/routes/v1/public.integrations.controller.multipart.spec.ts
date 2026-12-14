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
jest.mock('@gitroom/nestjs-libraries/media-retention/media.quota.guard', () => ({
  MediaQuotaGuard: class {},
}));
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

jest.mock('@gitroom/nestjs-libraries/upload/r2.uploader', () => ({
  createMultipartUpload: jest.fn(),
  prepareUploadParts: jest.fn(),
  completeMultipartUpload: jest.fn(),
  abortMultipartUpload: jest.fn(),
}));

import { PublicIntegrationsController } from './public.integrations.controller';
import * as r2 from '@gitroom/nestjs-libraries/upload/r2.uploader';
import { MediaQuotaExceededException } from '@gitroom/nestjs-libraries/media-retention/media.messages';
import { GIB } from '@gitroom/nestjs-libraries/media-retention/media.retention.config';

const org: any = { id: 'org1' };

const build = () => {
  const media: any = {
    saveUploadedFile: jest.fn().mockResolvedValue({ id: 'm1', path: 'p' }),
    assertCanStore: jest.fn().mockResolvedValue(undefined),
  };
  const none: any = {};
  const controller = new PublicIntegrationsController(
    none, none, media, none, none, none, none, none, none, none, none, none, none
  );
  return { controller, media };
};

const mkRes = () => {
  const res: any = { headersSent: false };
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('public API direct (multipart) upload', () => {
  const OLD = process.env.STORAGE_PROVIDER;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STORAGE_PROVIDER = 'cloudflare';
  });
  afterAll(() => {
    process.env.STORAGE_PROVIDER = OLD;
  });

  it('is refused on local storage', async () => {
    process.env.STORAGE_PROVIDER = 'local';
    const { controller } = build();
    await expect(
      controller.multipartCreate(org, { body: {} } as any, mkRes())
    ).rejects.toMatchObject({ status: 400 });
    expect(r2.createMultipartUpload).not.toHaveBeenCalled();
  });

  it('create maps fileName and size to the composer uploader shape', async () => {
    const { controller } = build();
    const req: any = { body: { fileName: 'film.mp4', size: 557000000 } };
    await controller.multipartCreate(org, req, mkRes());
    expect(r2.createMultipartUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          file: { name: 'film.mp4', size: 557000000 },
        }),
      }),
      expect.anything()
    );
  });

  it('create is refused BEFORE the transfer when the library is full (413 + code)', async () => {
    const { controller, media } = build();
    media.assertCanStore.mockRejectedValue(
      new MediaQuotaExceededException(10 * GIB, 10 * GIB, 557000000)
    );
    const req: any = { body: { fileName: 'film.mp4', size: 557000000 } };
    await expect(
      controller.multipartCreate(org, req, mkRes())
    ).rejects.toMatchObject({
      status: 413,
      response: expect.objectContaining({
        code: 'MEDIA_QUOTA_EXCEEDED',
        msg: expect.stringContaining('Your media library is full (10 GB used of 10 GB)'),
      }),
    });
    expect(media.assertCanStore).toHaveBeenCalledWith('org1', 557000000);
    expect(r2.createMultipartUpload).not.toHaveBeenCalled();
  });

  it('complete passes the real object size on for the quota', async () => {
    const { controller, media } = build();
    (r2.completeMultipartUpload as jest.Mock).mockResolvedValue({
      Location: 'https://cdn.example.com/abc.mp4',
    });
    const res = mkRes();
    res.locals = { uploadSize: 123456 };
    await controller.multipartComplete(
      org,
      { body: { fileName: 'film.mp4' } } as any,
      res
    );
    expect(media.saveUploadedFile).toHaveBeenCalledWith(
      'org1',
      'abc.mp4',
      'https://cdn.example.com/abc.mp4',
      'film.mp4',
      123456
    );
  });

  it('parts maps a number list to part objects', async () => {
    const { controller } = build();
    const req: any = { body: { key: 'k.mp4', uploadId: 'u', parts: [1, 2] } };
    await controller.multipartParts(org, req, mkRes());
    expect(req.body.partData).toEqual({
      key: 'k.mp4',
      uploadId: 'u',
      parts: [{ number: 1 }, { number: 2 }],
    });
    expect(r2.prepareUploadParts).toHaveBeenCalled();
  });

  it('parts with a non-list still reaches the validator as an empty list', async () => {
    const { controller } = build();
    const req: any = { body: { key: 'k', uploadId: 'u', parts: 'x' } };
    await controller.multipartParts(org, req, mkRes());
    expect(req.body.partData.parts).toEqual([]);
  });

  it('complete saves the media and answers with it', async () => {
    const { controller, media } = build();
    (r2.completeMultipartUpload as jest.Mock).mockResolvedValue({
      Location: 'https://cdn.example.com/abc.mp4',
    });
    const res = mkRes();
    await controller.multipartComplete(
      org,
      { body: { fileName: 'film.mp4' } } as any,
      res
    );
    expect(media.saveUploadedFile).toHaveBeenCalledWith(
      'org1',
      'abc.mp4',
      'https://cdn.example.com/abc.mp4',
      'film.mp4',
      undefined
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ id: 'm1', path: 'p' });
  });

  it('complete saves nothing when the completion was rejected', async () => {
    const { controller, media } = build();
    const res = mkRes();
    (r2.completeMultipartUpload as jest.Mock).mockImplementation(async () => {
      res.headersSent = true;
      return res;
    });
    await controller.multipartComplete(org, { body: {} } as any, res);
    expect(media.saveUploadedFile).not.toHaveBeenCalled();
  });
});
