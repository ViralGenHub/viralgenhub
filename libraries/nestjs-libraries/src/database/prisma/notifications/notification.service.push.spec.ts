import 'reflect-metadata';

jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock('@temporalio/common', () => ({ TypedSearchAttributes: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {},
}));
jest.mock(
  '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository',
  () => ({ OrganizationRepository: class {} })
);
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.search.attribute', () => ({
  organizationId: 'organizationId',
}));

import { NotificationService } from './notification.service';
import { MobilePushService } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.push.service';

const make = (push: any) => {
  const repo: any = { createNotification: jest.fn(async () => undefined) };
  return {
    repo,
    svc: new NotificationService(repo, {} as any, {} as any, {} as any, push),
  };
};

describe('NotificationService push is fire and forget', () => {
  it('a push that never answers does not delay the in-app notification', async () => {
    const push: any = { notifyOrganization: jest.fn(() => new Promise(() => {})) };
    const { svc, repo } = make(push);
    const winner = await Promise.race([
      svc.inAppNotification('o1', 'Your post has been published', 'ok').then(() => 'done'),
      new Promise((r) => setTimeout(() => r('blocked'), 500)),
    ]);
    expect(winner).toBe('done');
    expect(repo.createNotification).toHaveBeenCalledTimes(1);
    expect(push.notifyOrganization).toHaveBeenCalledWith('o1', 'published', undefined);
  });

  it('a push that rejects does not break the notification', async () => {
    const push: any = { notifyOrganization: jest.fn(async () => { throw new Error('boom'); }) };
    const { svc } = make(push);
    await expect(
      svc.inAppNotification('o1', 'Your post has been published', 'ok')
    ).resolves.toBeUndefined();
  });

  it('a hanging sender inside the real push service does not block the caller', async () => {
    const OLD = process.env.MOBILE_PUSH_ENABLED;
    process.env.MOBILE_PUSH_ENABLED = 'true';
    const repo: any = {
      devicesForOrganization: jest.fn(async () => [
        { token: 'ExponentPushToken[abcdefgh1]', userId: 'u1' },
      ]),
      deleteTokens: jest.fn(),
    };
    const push = new MobilePushService(repo);
    push.sender = () => new Promise(() => {});
    const { svc } = make(push);
    const winner = await Promise.race([
      svc.inAppNotification('o1', 'Your post has been published', 'ok').then(() => 'done'),
      new Promise((r) => setTimeout(() => r('blocked'), 500)),
    ]);
    process.env.MOBILE_PUSH_ENABLED = OLD;
    expect(winner).toBe('done');
  });
});

describe('Expo request', () => {
  it('has a 5 second timeout signal', async () => {
    const OLD = process.env.MOBILE_PUSH_ENABLED;
    process.env.MOBILE_PUSH_ENABLED = 'true';
    const seen: any[] = [];
    const realFetch = global.fetch;
    (global as any).fetch = jest.fn(async (_u: string, init: any) => {
      seen.push(init);
      return { ok: true, json: async () => ({ data: [{ status: 'ok' }] }) };
    });
    const repo: any = {
      devicesForOrganization: jest.fn(async () => [
        { token: 'ExponentPushToken[abcdefgh1]', userId: 'u1' },
      ]),
      deleteTokens: jest.fn(),
    };
    await new MobilePushService(repo).notifyOrganization('o1', 'failed');
    global.fetch = realFetch;
    process.env.MOBILE_PUSH_ENABLED = OLD;
    expect(seen).toHaveLength(1);
    expect(seen[0].signal).toBeInstanceOf(AbortSignal);
    expect(seen[0].signal.aborted).toBe(false);
  });
});
