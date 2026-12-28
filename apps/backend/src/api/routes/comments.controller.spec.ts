import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/database/prisma/comments/comments.service', () => ({
  CommentsService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/comments/comment.suggest.service', () => ({
  CommentSuggestService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/comments/comment.auto.service', () => ({
  CommentAutoService: class {},
}));

jest.mock('@gitroom/nestjs-libraries/database/prisma/ai-spend/ai.spend.service', () => ({
  AiSpendService: class {},
}));

import { CommentsController } from './comments.controller';

const make = () => {
  const service: any = {
    channels: jest.fn(),
    inbox: jest.fn(),
    sync: jest.fn(),
    reply: jest.fn(),
    like: jest.fn(),
    suggest: jest.fn(),
    status: jest.fn(),
    setChannel: jest.fn(),
    offAll: jest.fn(),
    monthSummary: jest.fn(),
    deliveredThisMonth: jest.fn().mockResolvedValue(3),
  };
  return { service, controller: new CommentsController(service, service, service, service) };
};
const org = (tier?: string): any => ({
  id: 'o1',
  subscription: tier ? { subscriptionTier: tier } : null,
});
const user: any = { id: 'u1', isSuperAdmin: true };

describe('CommentsController', () => {
  beforeAll(() => {
    process.env.COMPANION_ORGS = 'o1';
  });

  it('answers 403 to an ULTIMATE workspace that is not on COMPANION_ORGS', () => {
    process.env.COMPANION_ORGS = '';
    const { controller } = make();
    for (const call of calls(controller, org('ULTIMATE'))) {
      expect(call).toThrow(expect.objectContaining({ status: 403 }));
    }
    process.env.COMPANION_ORGS = 'o1';
  });

  const calls = (c: CommentsController, o: any) => [
    () => c.channels(o),
    () => c.inbox(o, {}),
    () => c.sync(o, { integrationId: 'i' }),
    () => c.reply(o, user, 'k', { text: 't' }),
    () => c.like(o, user, 'k'),
    () => c.suggest(o, 'k'),
    () => c.autoStatus(o),
    () => c.setAuto(o, { integrationId: 'i', enabled: false }),
    () => c.autoOff(o),
    () => c.usage(o),
  ];

  it.each([undefined, 'FREE', 'STANDARD', 'TEAM', 'PRO'])(
    'answers 403 on every route for plan %s, even for a platform admin',
    (tier) => {
      const { controller, service } = make();
      for (const call of calls(controller, org(tier))) {
        expect(call).toThrow(expect.objectContaining({ status: 403 }));
      }
      for (const fn of Object.values(service)) {
        expect(fn).not.toHaveBeenCalled();
      }
    }
  );

  it('lets only an owner or admin turn automatic replies on', () => {
    const { controller, service } = make();
    const member = { ...org('ULTIMATE'), users: [{ role: 'USER' }] };
    expect(() => controller.setAuto(member, { integrationId: 'i', enabled: true })).toThrow(
      expect.objectContaining({ status: 403 })
    );
    controller.setAuto(member, { integrationId: 'i', enabled: false });
    controller.setAuto({ ...org('ULTIMATE'), users: [{ role: 'ADMIN' }] }, { integrationId: 'i', enabled: true });
    expect(service.setChannel).toHaveBeenCalledTimes(2);
  });

  it('passes the session organization on for the In-house plan', async () => {
    const { controller, service } = make();
    calls(controller, org('ULTIMATE')).forEach((c) => c());
    expect(service.reply).toHaveBeenCalledWith('o1', 'u1', 'k', 't', undefined);
    expect(service.sync).toHaveBeenCalledWith('o1', 'i');
    expect(service.suggest).toHaveBeenCalledWith('o1', 'k', 5000);
    await new Promise((r) => setImmediate(r));
    expect(service.monthSummary).toHaveBeenCalledWith('o1', ['comment_sort', 'comment_draft'], 3);
  });
});
