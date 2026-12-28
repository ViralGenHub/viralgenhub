import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/database/prisma/comments/page.tidy.service', () => ({
  PageTidyService: class {},
}));

import { PageTidyController } from './page.tidy.controller';

const org = (tier: string, role = 'ADMIN'): any => ({
  id: 'o1',
  subscription: { subscriptionTier: tier },
  users: [{ role }],
});
const body = { integrationId: 'i', postIds: ['1_2'] };

describe('PageTidyController', () => {
  const service: any = { check: jest.fn(), hide: jest.fn(), unhide: jest.fn() };
  const controller = new PageTidyController(service);
  const user: any = { id: 'u' };

  beforeAll(() => {
    process.env.COMPANION_ORGS = 'o1';
  });

  it('is In-house only, and members cannot hide', () => {
    for (const o of [org('FREE'), org('TEAM'), org('PRO')]) {
      expect(() => controller.check(o, body)).toThrow(expect.objectContaining({ status: 403 }));
      expect(() => controller.hide(o, user, body)).toThrow(expect.objectContaining({ status: 403 }));
      expect(() => controller.unhide(o, user, body)).toThrow(expect.objectContaining({ status: 403 }));
    }
    expect(() => controller.hide(org('ULTIMATE', 'USER'), user, body)).toThrow(
      expect.objectContaining({ status: 403 })
    );
    expect(service.hide).not.toHaveBeenCalled();
    controller.hide(org('ULTIMATE'), user, body);
    expect(service.hide).toHaveBeenCalledWith('o1', 'u', 'i', ['1_2']);
  });
});
