import 'reflect-metadata';

jest.mock('@gitroom/nestjs-libraries/openai/openai.service', () => ({ OpenaiService: class {} }));
jest.mock('@gitroom/nestjs-libraries/openai/generation.error', () => ({ generationError: (e: any) => e }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
jest.mock('@gitroom/nestjs-libraries/videos/video.manager', () => ({ VideoManager: class {} }));
jest.mock('@gitroom/backend/services/auth/permissions/permission.exception.class', () => ({
  AuthorizationActions: {},
  Sections: {},
  SubscriptionException: class {},
}));
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock('@temporalio/common', () => ({ TypedSearchAttributes: class {} }));
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.search.attribute', () => ({ organizationId: 'x' }));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
jest.mock('@gitroom/nestjs-libraries/upload/remote.fetch', () => ({ fetchRemoteMedia: jest.fn() }));
jest.mock('@gitroom/nestjs-libraries/upload/custom.upload.validation', () => ({
  getMaxSize: () => 1024 * 1024 * 1024,
  uploadStreamToStorage: jest.fn(),
}));
const removeFile = jest.fn().mockResolvedValue(undefined);
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: {
    createStorage: () => ({ removeFile }),
    createProcessor: () => null,
  },
}));
jest.mock('@gitroom/nestjs-libraries/media-retention/media.retention.service', () => ({
  MediaRetentionService: class {},
}));

import { MediaService } from './media.service';
import { fetchRemoteMedia } from '@gitroom/nestjs-libraries/upload/remote.fetch';
import { uploadStreamToStorage } from '@gitroom/nestjs-libraries/upload/custom.upload.validation';
import { MediaQuotaExceededException } from '@gitroom/nestjs-libraries/media-retention/media.messages';
import { GIB } from '@gitroom/nestjs-libraries/media-retention/media.retention.config';

const build = () => {
  const repo: any = {
    saveFile: jest.fn().mockResolvedValue({ id: 'm1' }),
  };
  const retention: any = { assertCanStore: jest.fn().mockResolvedValue(undefined) };
  const none: any = {};
  const service = new MediaService(repo, none, none, none, none, retention);
  return { service, repo, retention };
};

describe('MediaService quota', () => {
  beforeEach(() => jest.clearAllMocks());

  it('saveFile records the size', async () => {
    const { service, repo } = build();
    await service.saveFile('o1', 'a.png', 'https://m/a.png', 'orig.png', 5000);
    expect(repo.saveFile).toHaveBeenCalledWith('o1', 'a.png', 'https://m/a.png', 'orig.png', 5000);
  });

  it('a stored file that does not fit is deleted again and the 413 is raised (no row)', async () => {
    const { service, repo, retention } = build();
    retention.assertCanStore.mockRejectedValue(
      new MediaQuotaExceededException(9 * GIB, 10 * GIB, 2 * GIB)
    );
    await expect(
      service.saveFile('o1', 'a.mp4', 'https://m/a.mp4', undefined, 2 * GIB)
    ).rejects.toMatchObject({ status: 413 });
    expect(removeFile).toHaveBeenCalledWith('https://m/a.mp4');
    expect(repo.saveFile).not.toHaveBeenCalled();
  });

  it('upload-from-url is refused before the body is read when the library is full', async () => {
    const { service, retention } = build();
    const cancel = jest.fn();
    (fetchRemoteMedia as jest.Mock).mockResolvedValue({
      headers: new Map([['content-length', '5000']]) as any,
      body: { cancel },
    });
    (fetchRemoteMedia as jest.Mock).mockResolvedValue({
      headers: { get: () => '5000' },
      body: { cancel },
    });
    retention.assertCanStore.mockRejectedValue(
      new MediaQuotaExceededException(10 * GIB, 10 * GIB, 5000)
    );
    await expect(service.uploadFromUrl('o1', 'https://x/a.png')).rejects.toMatchObject({
      status: 413,
      response: expect.objectContaining({ code: 'MEDIA_QUOTA_EXCEEDED' }),
    });
    expect(retention.assertCanStore).toHaveBeenCalledWith('o1', 5000);
    expect(cancel).toHaveBeenCalled();
    expect(uploadStreamToStorage).not.toHaveBeenCalled();
  });

  it('upload-from-url saves the byte count the stream cap counted', async () => {
    const { service, repo } = build();
    (fetchRemoteMedia as jest.Mock).mockResolvedValue({
      headers: { get: () => null },
      body: { cancel: jest.fn() },
    });
    (uploadStreamToStorage as jest.Mock).mockResolvedValue({
      originalname: 'x.png',
      path: 'https://m/x.png',
      size: 777,
    });
    await service.uploadFromUrl('o1', 'https://x/a.png');
    expect(repo.saveFile).toHaveBeenCalledWith('o1', 'x.png', 'https://m/x.png', undefined, 777);
  });

  it('delete goes through the retention service (real deletion, 409 when in use)', async () => {
    const { service, retention } = build();
    retention.deleteOne = jest.fn().mockResolvedValue({ id: 'm1', deleted: true });
    expect(await service.deleteMedia('o1', 'm1')).toEqual({ id: 'm1', deleted: true });
    expect(retention.deleteOne).toHaveBeenCalledWith('o1', 'm1');
  });
});
