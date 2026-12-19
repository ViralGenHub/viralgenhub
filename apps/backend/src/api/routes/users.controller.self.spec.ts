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

// #148: GET /user/self must never carry the password hash
describe('UsersController.getSelf', () => {
  it('drops password even if the middleware loaded it', async () => {
    const controller = new UsersController(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { canView: async () => false } as any, { policyFor: async () => ({ reason: null as any, satisfied: true, blocked: false, forceSetup: false, graceDaysLeft: null as any, graceEndsAt: null as any }), nudgeFor: async () => ({ enabled: false, nudge: false }), revokeSession: async () => ({}) } as any,
      {} as any
  );
    const res: any = await controller.getSelf(
      { id: 'u1', email: 'u@x.test', password: 'bcrypt-hash', isSuperAdmin: false } as any,
      { id: 'org1', users: [{ role: 'ADMIN' }], apiKey: 'k' } as any,
      { cookies: {}, headers: {} } as any
    );
    expect(res).not.toHaveProperty('password');
    expect(JSON.stringify(res)).not.toContain('bcrypt-hash');
    expect(res.id).toBe('u1');
    expect(res.orgId).toBe('org1');
    expect(res.security).toMatchObject({ enabled: false, nudge: false });
    expect(res.engineUi).toMatchObject({ overview: false, ideas: false, results: false });
  });

  it('adds engineUi booleans (additive) and takes overview from the overview service', async () => {
    process.env.ENGINE_UI_ORGS = 'org1';
    const controller = new UsersController(
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
      { canView: async () => true } as any, { policyFor: async () => ({ reason: null as any, satisfied: true, blocked: false, forceSetup: false, graceDaysLeft: null as any, graceEndsAt: null as any }), nudgeFor: async () => ({ enabled: false, nudge: false }), revokeSession: async () => ({}) } as any,
      {} as any
  );
    const res: any = await controller.getSelf(
      { id: 'u1', email: 'u@x.test', isSuperAdmin: false } as any,
      { id: 'org1', users: [{ role: 'ADMIN' }], apiKey: 'k' } as any,
      { cookies: {}, headers: {} } as any
    );
    expect(res.engineUi).toMatchObject({ ideas: true, results: true, overview: true });
    const off: any = await controller.getSelf(
      { id: 'u1', email: 'u@x.test', isSuperAdmin: false } as any,
      { id: 'org9', users: [{ role: 'ADMIN' }], apiKey: 'k' } as any,
      { cookies: {}, headers: {} } as any
    );
    expect(off.engineUi.ideas).toBe(false);
    delete process.env.ENGINE_UI_ORGS;
  });
});

describe('UsersController.getOverview', () => {
  const make = (canView: boolean) =>
    new UsersController(
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
      { canView: async () => canView, getOverview: async () => ({ workspaces: [] as any[] }) } as any, { policyFor: async () => ({ reason: null as any, satisfied: true, blocked: false, forceSetup: false, graceDaysLeft: null as any, graceEndsAt: null as any }), nudgeFor: async () => ({ enabled: false, nudge: false }), revokeSession: async () => ({}) } as any,
      {} as any
  );

  it('answers 403 engine_feature_off (never 401) when the overview is off', async () => {
    const err: any = await make(false)
      .getOverview({ id: 'u1' } as any, { id: 'org1' } as any)
      .catch((e) => e);
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toEqual({ code: 'engine_feature_off' });
  });

  it('returns the overview when enabled', async () => {
    const res = await make(true).getOverview({ id: 'u1' } as any, { id: 'org1' } as any);
    expect(res).toEqual({ workspaces: [] });
  });
});
