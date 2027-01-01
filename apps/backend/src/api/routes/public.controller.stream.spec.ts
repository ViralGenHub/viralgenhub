import 'reflect-metadata';
// ESM-only, and not used by the code under test
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/track/track.service', () => ({
  TrackService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/agent/agent.graph.insert.service', () => ({
  AgentGraphInsertService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service',
  () => ({ SubscriptionService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhooks.dto', () => ({
  OnlyURL: class {},
}));
jest.mock('@gitroom/nestjs-libraries/dtos/comments/add.comment.dto', () => ({
  CreatePublicCommentDto: class {},
}));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator', () => ({
  isSafePublicHttpsUrl: jest.fn(async () => true),
}));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher', () => ({
  ssrfSafeDispatcher: {},
}));
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: {
    createStorage: () => {
      const { LocalStorage } = require('@gitroom/nestjs-libraries/upload/local.storage');
      return new LocalStorage('/uploads');
    },
  },
}));

import { Writable } from 'stream';
import { PublicController } from './public.controller';

const stored = 'https://app.example.test/uploads/2027/01/01/a.mp4';

const fakeRes = () => {
  const headers: Record<string, string> = {};
  const res: any = new Writable({ write: (_c, _e, cb) => cb() });
  res.headers = headers;
  res.setHeader = (k: string, v: string) => {
    headers[k.toLowerCase()] = v;
  };
  res.status = jest.fn(() => res);
  res.send = jest.fn(() => res);
  return res;
};

const stream = async (url: string) => {
  const res = fakeRes();
  const controller = new PublicController(
    {} as any,
    {} as any,
    {} as any,
    {} as any
  );
  await controller.streamFile({ url } as any, res, { on: jest.fn() } as any);
  return res;
};

describe('GET /public/stream', () => {
  const realFetch = global.fetch;
  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.example.test';
    global.fetch = jest.fn(
      async () =>
        new Response('<script>1</script>', {
          headers: { 'content-type': 'text/html' },
        })
    ) as any;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('never passes on the remote content type', async () => {
    const res = await stream(stored);
    expect(res.headers['content-type']).toBe('video/mp4');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBe(
      "default-src 'none'; sandbox"
    );
  });

  it.each([
    'https://elsewhere.example/x.mp4',
    'https://app.example.test/uploads/../api/x.mp4',
  ])('refuses a URL that is not a stored file: %s', async (url) => {
    const res = await stream(url);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
