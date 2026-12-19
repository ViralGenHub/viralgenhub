// The heavy imports of the controller (Stripe, auth, Sentry...) are not what is
// under test; nothing here connects to anything.
jest.mock('bcrypt', () => ({ hashSync: jest.fn(), compareSync: jest.fn() }));
jest.mock('@gitroom/backend/services/auth/auth.service', () => ({
  AuthService: class {},
}));
jest.mock('@gitroom/backend/services/auth/permissions/permissions.ability', () => ({
  CheckPolicies: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/services/payment/payment.service', () => ({
  PaymentService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({
  UsersService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/track/track.service', () => ({
  TrackService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service',
  () => ({ SubscriptionService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing', () => ({
  pricing: {},
  TRIALS_ENABLED: false,
}));

import { UsersController } from './users.controller';

const make = () => {
  const mobile: any = {
    createHandoff: jest.fn(async () => ({ code: 'c' })),
    registerDevice: jest.fn(async () => ({ ok: true })),
  };
  const controller = new UsersController(
    {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, mobile
  );
  return { controller, mobile };
};

describe('UsersController.mobileHandoff', () => {
  it('passes purpose, challenge and the current workspace to the service', async () => {
    const { controller, mobile } = make();
    const body = { purpose: 'login' as const, challenge: 'x'.repeat(43) };
    expect(await controller.mobileHandoff({ id: 'u1' } as any, { id: 'org1' } as any, body, { cookies: {}, headers: {} } as any)).toEqual({ code: 'c' });
    expect(mobile.createHandoff).toHaveBeenCalledWith('u1', {
      purpose: 'login',
      challenge: 'x'.repeat(43),
      organizationId: 'org1',
    });
  });

  it('is refused while impersonating', () => {
    const { controller, mobile } = make();
    expect(() =>
      controller.mobileHandoff({ id: 'u1' } as any, { id: 'org1' } as any, { purpose: 'connect' }, { cookies: { impersonate: 'x' }, headers: {} } as any)
    ).toThrow();
    expect(mobile.createHandoff).not.toHaveBeenCalled();
  });
});
