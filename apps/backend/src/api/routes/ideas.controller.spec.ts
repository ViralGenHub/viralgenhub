import 'reflect-metadata';
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service',
  () => ({ IdeaService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/services/engine.features', () => ({
  EngineFeatures: class {},
}));
jest.mock(
  '@gitroom/backend/services/auth/permissions/permissions.service',
  () => ({ PermissionsService: class {} })
);

import { IdeasController } from './ideas.controller';

describe('IdeasController approve', () => {
  const org = { id: 'o', createdAt: new Date(), users: [{ role: 'ADMIN' }] };
  const make = (room: boolean) => {
    const approve = jest.fn().mockResolvedValue({ group: 'g' });
    const check = jest.fn().mockResolvedValue({ can: () => room });
    const controller = new IdeasController(
      { approve } as any,
      { isEnabled: () => true } as any,
      { check } as any
    );
    return { controller, approve };
  };

  it('refuses when the month’s posts are used up', async () => {
    const { controller, approve } = make(false);
    await expect(
      controller.approve(org as any, { id: 'u' } as any, 'i', {} as any)
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'plan_post_limit' },
    });
    expect(approve).not.toHaveBeenCalled();
  });

  it('makes the draft when there is room', async () => {
    const { controller, approve } = make(true);
    await expect(
      controller.approve(org as any, { id: 'u' } as any, 'i', {} as any)
    ).resolves.toEqual({ group: 'g' });
    expect(approve).toHaveBeenCalled();
  });
});
