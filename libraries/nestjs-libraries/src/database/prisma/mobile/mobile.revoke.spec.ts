import 'reflect-metadata';

jest.mock('@gitroom/backend/services/auth/auth.service', () => ({
  AuthService: { hashPassword: jest.fn(async (p: string) => `hashed:${p}`) },
}));

import { SecurityRepository } from '@gitroom/nestjs-libraries/database/prisma/security/security.repository';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';

// Wherever sessions are revoked, the user's unused native app hand-off codes go.
describe('hand-off codes are deleted when sessions are revoked', () => {
  it('sign out everywhere / other sessions / "this wasn\'t me" (security repository)', async () => {
    const deleted: any[] = [];
    const session = {
      model: {
        userSession: {
          findMany: jest.fn(async () => [{ id: 's1' }]),
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
      },
    };
    const handoff = {
      model: { mobileHandoff: { deleteMany: jest.fn(async (a: any) => deleted.push(a)) } },
    };
    const repo = new SecurityRepository(
      {} as any,
      session as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      handoff as any
    );
    expect(await repo.revokeAllSessions('u1')).toEqual(['s1']);
    expect(deleted).toEqual([{ where: { userId: 'u1' } }]);
    await repo.revokeAllSessions('u1', 'keep');
    expect(deleted).toHaveLength(2);
  });

  it('password reset / change (users repository)', async () => {
    const order: string[] = [];
    const user = {
      model: {
        user: { update: jest.fn(async () => { order.push('update'); return { id: 'u1' }; }) },
      },
    };
    const handoff = {
      model: {
        mobileHandoff: {
          deleteMany: jest.fn(async (a: any) => { order.push(JSON.stringify(a)); }),
        },
      },
    };
    const repo = new UsersRepository(user as any, {} as any, handoff as any);
    await repo.updatePassword('u1', 'pw');
    expect(order).toEqual([JSON.stringify({ where: { userId: 'u1' } }), 'update']);
  });
});
