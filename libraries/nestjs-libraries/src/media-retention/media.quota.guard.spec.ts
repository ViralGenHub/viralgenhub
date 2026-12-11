import { MediaQuotaGuard } from './media.quota.guard';
import { MediaQuotaExceededException } from './media.messages';
import { GIB } from './media.retention.config';

const ctx = (req: any): any => ({ switchToHttp: () => ({ getRequest: () => req }) });

describe('MediaQuotaGuard (runs before multer reads the body)', () => {
  it('passes the Content-Length to the quota check and lets a fitting upload through', async () => {
    const retention: any = { assertCanStore: jest.fn().mockResolvedValue(undefined) };
    const ok = await new MediaQuotaGuard(retention).canActivate(
      ctx({ org: { id: 'o1' }, headers: { 'content-length': '2048' } })
    );
    expect(ok).toBe(true);
    expect(retention.assertCanStore).toHaveBeenCalledWith('o1', 2048);
  });

  it('refuses with the 413 + code when the library is full, before any transfer', async () => {
    const retention: any = {
      assertCanStore: jest
        .fn()
        .mockRejectedValue(new MediaQuotaExceededException(10 * GIB, 10 * GIB)),
    };
    await expect(
      new MediaQuotaGuard(retention).canActivate(
        ctx({ org: { id: 'o1' }, headers: {} })
      )
    ).rejects.toMatchObject({
      status: 413,
      response: expect.objectContaining({ code: 'MEDIA_QUOTA_EXCEEDED' }),
    });
    expect(retention.assertCanStore).toHaveBeenCalledWith('o1', 0);
  });

  it('does nothing without an organization (auth handles that)', async () => {
    const retention: any = { assertCanStore: jest.fn() };
    expect(await new MediaQuotaGuard(retention).canActivate(ctx({ headers: {} }))).toBe(true);
    expect(retention.assertCanStore).not.toHaveBeenCalled();
  });
});
