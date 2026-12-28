import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.repository', () => ({
  BrandVoiceRepository: class {},
}));

import { BrandVoiceController } from './brand.voice.controller';

const org = (tier: string, role = 'ADMIN'): any => ({
  id: 'o1',
  subscription: { subscriptionTier: tier },
  users: [{ role }],
});
const user: any = { id: 'u1' };
const body = { voice: 'v', facts: [] as string[], avoid: [] as string[] };

describe('BrandVoiceController', () => {
  const prev = process.env.COMPANION_ORGS;
  beforeAll(() => {
    process.env.COMPANION_ORGS = 'o1';
  });
  afterAll(() => {
    process.env.COMPANION_ORGS = prev;
  });

  it('has the same gate as comments, and only an owner or admin saves', () => {
    const service: any = { get: jest.fn(), save: jest.fn() };
    const controller = new BrandVoiceController(service);
    expect(() => controller.get(org('PRO'))).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => controller.save(org('PRO'), user, body)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => controller.save(org('ULTIMATE', 'USER'), user, body)).toThrow(
      expect.objectContaining({ status: 403 })
    );
    expect(service.save).not.toHaveBeenCalled();
    controller.get(org('ULTIMATE', 'USER'));
    controller.save(org('ULTIMATE'), user, body);
    expect(service.get).toHaveBeenCalledWith('o1');
    expect(service.save).toHaveBeenCalledWith('o1', 'u1', body);
  });
});
