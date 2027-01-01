jest.mock('@simplewebauthn/server', () => ({}));
jest.mock('@gitroom/backend/services/auth/providers/providers.manager', () => ({
  AuthProviderManager: class {},
}));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({
  NewsletterService: { register: jest.fn() },
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({
  UsersService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service',
  () => ({ OrganizationService: class {} })
);
jest.mock('@gitroom/nestjs-libraries/database/prisma/security/security.service', () => ({
  SecurityService: class {},
}));

import { AuthService } from './auth.service';

describe('AuthService: a password reset link works once', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret';
    process.env.FRONTEND_URL = 'https://app.example.test';
  });

  const build = () => {
    const user = {
      id: 'u1',
      email: 'a@example.test',
      providerName: 'LOCAL',
      tokenVersion: 0,
    };
    const users: any = {
      getUserByEmail: jest.fn(async () => user),
      getUserById: jest.fn(async () => ({ ...user })),
      updatePassword: jest.fn(async () => {
        user.tokenVersion += 1;
        return { id: 'u1' };
      }),
    };
    const email: any = { sendEmailSync: jest.fn() };
    const svc = new AuthService(users, {} as any, email, {} as any, {} as any);
    const link = async () => {
      await svc.forgot(user.email);
      const html: string = email.sendEmailSync.mock.calls.at(-1)[2];
      return html.match(/auth\/forgot\/([\w-]+\.[\w-]+\.[\w-]+)/)![1];
    };
    const use = (token: string) =>
      svc.forgotReturn({ token, password: 'x', repeatPassword: 'x' } as any);
    return { users, link, use };
  };

  it('changes the password the first time only', async () => {
    const { users, link, use } = build();
    const token = await link();
    expect(await use(token)).toBeTruthy();
    expect(await use(token)).toBeFalsy();
    expect(users.updatePassword).toHaveBeenCalledTimes(1);
  });

  it('also cancels the other links asked for before the reset', async () => {
    const { link, use } = build();
    const first = await link();
    const second = await link();
    expect(await use(second)).toBeTruthy();
    expect(await use(first)).toBeFalsy();
  });
});
