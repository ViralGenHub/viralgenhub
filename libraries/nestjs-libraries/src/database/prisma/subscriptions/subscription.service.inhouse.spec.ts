// In-house (ULTIMATE) is never set or overwritten by a payment provider.
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  () => ({ IntegrationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.repository',
  () => ({ SubscriptionRepository: class {} })
);

import { SubscriptionService } from './subscription.service';

const setup = (currentTier?: string) => {
  const repo = {
    getSubscriptionByCustomerId: jest
      .fn()
      .mockResolvedValue(
        currentTier ? { provider: 'STRIPE', subscriptionTier: currentTier } : null
      ),
    getSubscriptionByOrgId: jest
      .fn()
      .mockResolvedValue(
        currentTier ? { provider: 'REVENUECAT', subscriptionTier: currentTier } : null
      ),
    createOrUpdateSubscription: jest.fn().mockResolvedValue({ ok: true }),
    deleteSubscriptionByCustomerId: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const service = new SubscriptionService(repo as any, {} as any, {} as any);
  (service as any).modifySubscription = jest.fn().mockResolvedValue(true);
  (service as any).modifySubscriptionByOrg = jest.fn().mockResolvedValue(true);
  return { service, repo };
};

describe('SubscriptionService, In-house tier', () => {
  it('a webhook cannot set ULTIMATE', async () => {
    const { service, repo } = setup('STANDARD');
    const res = await service.createOrUpdateSubscription(
      'STRIPE', false, 'id', 'cus_1', 100, 'ULTIMATE' as any, 'MONTHLY', null
    );
    expect(res).toEqual({});
    expect(repo.createOrUpdateSubscription).not.toHaveBeenCalled();
  });

  it('a webhook cannot overwrite an In-house subscription', async () => {
    const { service, repo } = setup('ULTIMATE');
    const res = await service.createOrUpdateSubscription(
      'STRIPE', false, 'id', 'cus_1', 25, 'TEAM', 'MONTHLY', null
    );
    expect(res).toEqual({});
    expect(repo.createOrUpdateSubscription).not.toHaveBeenCalled();
  });

  it('a webhook still sets a sold plan', async () => {
    const { service, repo } = setup('STANDARD');
    await service.createOrUpdateSubscription(
      'STRIPE', false, 'id', 'cus_1', 25, 'TEAM', 'MONTHLY', null
    );
    expect(repo.createOrUpdateSubscription).toHaveBeenCalled();
  });

  it('an admin grant (with an org) may set ULTIMATE', async () => {
    const { service, repo } = setup();
    await service.createOrUpdateSubscription(
      'STRIPE', false, 'id', 'user1', 100, 'ULTIMATE' as any, 'MONTHLY', null, undefined, 'org1'
    );
    expect(repo.createOrUpdateSubscription).toHaveBeenCalled();
  });

  it('a store provider cannot set or overwrite In-house by org', async () => {
    for (const [tier, billing] of [['STANDARD', 'ULTIMATE'], ['ULTIMATE', 'TEAM']]) {
      const { service, repo } = setup(tier);
      const res = await service.createOrUpdateSubscriptionByOrg(
        false, 'org1', 'REVENUECAT', 'id', 25, billing as any, 'MONTHLY', null
      );
      expect(res).toEqual({});
      expect(repo.createOrUpdateSubscription).not.toHaveBeenCalled();
    }
  });

  it('a provider cancellation does not delete an In-house subscription', async () => {
    const { service, repo } = setup('ULTIMATE');
    expect(await service.deleteSubscription('cus_1', 'STRIPE')).toEqual({ count: 0 });
    expect(repo.deleteSubscriptionByCustomerId).not.toHaveBeenCalled();
  });
});
