const send = jest.fn();
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(async () => 'https://signed.example.com'),
}));
jest.mock('@aws-sdk/client-s3', () => {
  const command = class {
    constructor(public input: any) {}
  };
  return {
    S3Client: class {
      send = send;
    },
    UploadPartCommand: command,
    ListPartsCommand: command,
    CreateMultipartUploadCommand: command,
    CompleteMultipartUploadCommand: command,
    AbortMultipartUploadCommand: command,
    PutObjectCommand: command,
    GetObjectCommand: command,
    HeadObjectCommand: command,
    DeleteObjectCommand: command,
  };
});

import handleR2Upload from './r2.uploader';

const res = () => {
  const r: any = { locals: {} };
  r.status = jest.fn(() => r);
  r.json = jest.fn(() => r);
  return r;
};

const call = async (endpoint: string, org: string, body: any) => {
  const r = res();
  await handleR2Upload(endpoint, { org: { id: org }, body } as any, r);
  return r.status.mock.calls[0][0] as number;
};

describe('multipart upload ownership', () => {
  const owned = { key: 'abc.mp4', uploadId: 'up-1' };
  const steps: [string, any][] = [
    ['prepare-upload-parts', { partData: { ...owned, parts: [{ number: 1 }] } }],
    ['sign-part', { ...owned, partNumber: 1 }],
    ['list-parts', owned],
    ['complete-multipart-upload', { ...owned, parts: 'bad' }],
    ['abort-multipart-upload', owned],
  ];

  beforeAll(async () => {
    send.mockResolvedValue({ UploadId: 'up-1', Key: 'abc.mp4', Parts: [] });
    await call('create-multipart-upload', 'org-a', {
      file: { name: 'a.mp4', size: 10 },
    });
  });

  beforeEach(() => send.mockClear());

  it.each(steps)('%s refuses another workspace', async (endpoint, body) => {
    expect(await call(endpoint, 'org-b', body)).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it('refuses another key under an upload of the same workspace', async () => {
    expect(
      await call('abort-multipart-upload', 'org-a', {
        key: 'other.mp4',
        uploadId: 'up-1',
      })
    ).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(steps)('%s serves the owner', async (endpoint, body) => {
    expect(await call(endpoint, 'org-a', body)).not.toBe(403);
  });
});
