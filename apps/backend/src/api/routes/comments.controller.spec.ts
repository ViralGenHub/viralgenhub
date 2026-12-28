import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/database/prisma/comments/comments.service', () => ({
  CommentsService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/comments/comment.suggest.service', () => ({
  CommentSuggestService: class {},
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
  };
  return { service, controller: new CommentsController(service, service) };
};
const org = (tier?: string): any => ({
  id: 'o1',
  subscription: tier ? { subscriptionTier: tier } : null,
});
const user: any = { id: 'u1', isSuperAdmin: true };

describe('CommentsController', () => {
  const calls = (c: CommentsController, o: any) => [
    () => c.channels(o),
    () => c.inbox(o, {}),
    () => c.sync(o, { integrationId: 'i' }),
    () => c.reply(o, user, 'k', { text: 't' }),
    () => c.like(o, user, 'k'),
    () => c.suggest(o, 'k'),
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

  it('passes the session organization on for the In-house plan', () => {
    const { controller, service } = make();
    calls(controller, org('ULTIMATE')).forEach((c) => c());
    expect(service.reply).toHaveBeenCalledWith('o1', 'u1', 'k', 't');
    expect(service.sync).toHaveBeenCalledWith('o1', 'i');
    expect(service.suggest).toHaveBeenCalledWith('o1', 'k', 5000);
  });
});
