import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/user/org.from.request', () => ({
  GetOrgFromRequest: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({
  MediaService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/media/upload.dto', () => ({
  UploadDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/upload/multer.stream.engine', () => ({
  streamUploadOptions: () => ({}),
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({
  SubscriptionService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/media/save.media.information.dto', () => ({
  SaveMediaInformationDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/videos/video.dto', () => ({
  VideoDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/media-retention/media.quota.guard', () => ({
  MediaQuotaGuard: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/media-retention/media.retention.service', () => ({
  MediaRetentionService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/media/cleanup.dto', () => ({
  CleanupDto: class {
    catch() {}
  },
  cleanupSelector: jest.fn(),
}));
jest.mock('@gitroom/nestjs-libraries/dtos/videos/video.function.dto', () => ({
  VideoFunctionDto: class {
    catch() {}
  },
}));
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

import { MediaController } from './media.controller';

describe('POST /media/save-media', () => {
  it('is refused unless Transloadit, its only caller, is set up', async () => {
    delete process.env.TRANSLOADIT_AUTH;
    process.env.CLOUDFLARE_BUCKET_URL = 'https://cdn.example.com';
    const saveFile = jest.fn();
    const controller: any = Object.create(MediaController.prototype);
    controller._mediaService = { saveFile };
    await expect(
      controller.saveMedia(
        { id: 'org-b' },
        {},
        'someone-elses.mp4',
        'x.mp4'
      )
    ).rejects.toThrow();
    expect(saveFile).not.toHaveBeenCalled();
  });
});
