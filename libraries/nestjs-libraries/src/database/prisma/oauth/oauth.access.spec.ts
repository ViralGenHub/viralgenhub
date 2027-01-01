jest.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({
  PrismaRepository: class {},
}));
jest.mock('@gitroom/helpers/auth/auth.service', () => ({
  AuthService: { fixedEncryption: (v: string) => `enc:${v}` },
}));

import { OAuthRepository } from './oauth.repository';
import { OAuthService } from './oauth.service';

const serviceWith = (organizations: any[]) => {
  const findFirst = jest.fn(async (_query: any) => ({
    organizationId: 'org1',
    userId: 'u1',
    organization: { id: 'org1' },
    user: { id: 'u1', organizations },
  }));
  const repo = new OAuthRepository(
    {} as any,
    { model: { oAuthAuthorization: { findFirst } } } as any,
    {} as any
  );
  return { service: new OAuthService(repo), findFirst };
};

describe('OAuth access tokens follow the approving member', () => {
  it('is refused once the user is no longer a member', async () => {
    const { service } = serviceWith([{ organizationId: 'other', role: 'USER' }]);
    expect(await service.getOrgByOAuthToken('pos_x')).toBeNull();
  });

  it('carries the role of the member, not SUPERADMIN', async () => {
    const { service } = serviceWith([{ organizationId: 'org1', role: 'USER' }]);
    expect(await service.getOrgByOAuthToken('pos_x')).toMatchObject({
      role: 'USER',
      organization: { id: 'org1' },
    });
  });

  it('only looks at live users, workspaces and memberships', async () => {
    const { service, findFirst } = serviceWith([]);
    await service.getOrgByOAuthToken('pos_x');
    const query: any = findFirst.mock.calls[0][0];
    expect(query.where).toMatchObject({
      accessToken: 'enc:pos_x',
      revokedAt: null,
      organization: { deletedAt: null },
      user: { deletedAt: null, disabled: false },
    });
    expect(query.include.user.select.organizations.where).toEqual({
      disabled: false,
    });
  });
});
