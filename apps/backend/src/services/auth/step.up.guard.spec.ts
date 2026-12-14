jest.mock('@simplewebauthn/server', () => ({}));
import { StepUpGuard } from './step.up.guard';

const ctx = (sessionKey?: string) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ sessionKey }) }) }) as any;

describe('StepUpGuard', () => {
  it('lets a fresh step-up through', async () => {
    const guard = new StepUpGuard({ isStepUpFresh: async () => true } as any);
    await expect(guard.canActivate(ctx('s1'))).resolves.toBe(true);
  });

  it('answers 403 STEP_UP_REQUIRED (the code the frontend turns into a dialog) when stale', async () => {
    const guard = new StepUpGuard({ isStepUpFresh: async () => false } as any);
    const err: any = await guard.canActivate(ctx('s1')).catch((e) => e);
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toMatchObject({ code: 'STEP_UP_REQUIRED' });
  });

  it('asks the service about this request session', async () => {
    const fresh = jest.fn(async () => true);
    await new StepUpGuard({ isStepUpFresh: fresh } as any).canActivate(ctx('abc'));
    expect(fresh).toHaveBeenCalledWith('abc');
  });
});
