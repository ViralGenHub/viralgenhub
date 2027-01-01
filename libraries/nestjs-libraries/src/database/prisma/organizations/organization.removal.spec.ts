jest.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({
  PrismaRepository: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service',
  () => ({ NotificationService: class {} })
);
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.service',
  () => ({ AutopostService: class {} })
);

import { OrganizationRepository } from './organization.repository';
import { OrganizationService } from './organization.service';

const build = (removedRole: 'ADMIN' | 'USER') => {
  const updateOrg = jest.fn(async () => ({}));
  const revoke = jest.fn(async (_args: any) => ({ count: 1 }));
  const userOrg: any = {
    model: {
      userOrganization: {
        delete: jest.fn(async () => ({ userId: 'u2', role: removedRole })),
        create: jest.fn(async () => ({})),
      },
    },
  };
  const organization: any = {
    model: {
      organization: {
        update: updateOrg,
        findFirst: jest.fn(async () => ({ subscription: null })),
        findMany: jest.fn(async () => [
          { id: 'org1', users: [{ role: removedRole }] },
        ]),
      },
    },
  };
  const user: any = {
    model: { user: { findFirst: jest.fn(async () => null), update: jest.fn() } },
  };
  const repo = new (OrganizationRepository as any)(organization, userOrg, user, {
    model: { oAuthAuthorization: { updateMany: revoke } },
  }) as OrganizationRepository;
  const notifications: any = { apiKeyReplaced: jest.fn() };
  const service = new OrganizationService(repo, notifications);
  return { repo, service, updateOrg, revoke, notifications };
};

const owner: any = { id: 'org1', users: [{ role: 'SUPERADMIN' }] };
const grant = {
  where: { organizationId: 'org1', userId: 'u2', revokedAt: null },
  data: { revokedAt: expect.any(Date) },
};

describe('removing a workspace member', () => {
  it('revokes their OAuth grants', async () => {
    const { service, revoke } = build('USER');
    await service.deleteTeamMember(owner, 'u2');
    expect(revoke).toHaveBeenCalledWith(grant);
  });

  it('revokes old grants when they are added again', async () => {
    const { repo, revoke } = build('USER');
    await repo.addUserToOrg('u2', 'invite1', 'org1', 'USER');
    expect(revoke).toHaveBeenCalledWith(grant);
  });

  it('replaces the API key and says so when they could see it', async () => {
    const { service, updateOrg, notifications } = build('ADMIN');
    await service.deleteTeamMember(owner, 'u2');
    expect(updateOrg).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'org1' },
        data: { apiKey: expect.any(String) },
      })
    );
    expect(notifications.apiKeyReplaced).toHaveBeenCalledWith('org1');
  });

  it('leaves the API key alone when they could not see it', async () => {
    const { service, updateOrg, notifications } = build('USER');
    await service.deleteTeamMember(owner, 'u2');
    expect(updateOrg).not.toHaveBeenCalled();
    expect(notifications.apiKeyReplaced).not.toHaveBeenCalled();
  });
});
