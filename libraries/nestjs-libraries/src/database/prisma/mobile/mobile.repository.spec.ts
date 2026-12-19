import 'reflect-metadata';
import { MobileRepository } from './mobile.repository';

// Fake Prisma: records the queries; nothing connects to anything.
const make = () => {
  const calls: any[] = [];
  const rec = (name: string) => (arg: any) => {
    const c = { name, arg };
    calls.push(c);
    return c;
  };
  const device = {
    model: {
      userDevice: {
        deleteMany: rec('device.deleteMany'),
        upsert: rec('device.upsert'),
      },
    },
  };
  const transaction = {
    model: {
      $transaction: jest.fn(async (ops: any[]) => {
        calls.push({ name: 'transaction', ops });
        return ops;
      }),
    },
  };
  const repo = new MobileRepository(
    device as any,
    {} as any,
    {} as any,
    {} as any,
    transaction as any
  );
  return { repo, calls, transaction };
};

describe('MobileRepository.upsertDevice', () => {
  it('moves a token between accounts in one transaction that drops the old owner row', async () => {
    const { repo, transaction } = make();
    await repo.upsertDevice('u2', { token: 'ExponentPushToken[abcdefgh1]', platform: 'ios' });
    expect(transaction.model.$transaction).toHaveBeenCalledTimes(1);
    const ops = transaction.model.$transaction.mock.calls[0][0];
    expect(ops).toHaveLength(2);
    // first: delete the row of anyone else holding this token
    expect(ops[0].name).toBe('device.deleteMany');
    expect(ops[0].arg.where).toEqual({
      token: 'ExponentPushToken[abcdefgh1]',
      userId: { not: 'u2' },
    });
    // then: the token belongs to the caller
    expect(ops[1].name).toBe('device.upsert');
    expect(ops[1].arg.where).toEqual({ token: 'ExponentPushToken[abcdefgh1]' });
    expect(ops[1].arg.create.userId).toBe('u2');
    expect(ops[1].arg.update.userId).toBe('u2');
  });
});
