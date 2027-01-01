jest.mock('./webhooks.repository', () => ({ WebhooksRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhooks.dto', () => ({}));

import { WebhooksService } from './webhooks.service';

const build = (existing: any = null) => {
  const repo: any = {
    getWebhook: jest.fn().mockResolvedValue(existing),
    countOwnIntegrations: jest.fn(
      async (_org: string, ids: string[]) =>
        ids.filter((id) => id.startsWith('mine')).length
    ),
    createWebhook: jest.fn().mockResolvedValue({ id: 'w1' }),
  };
  return { service: new WebhooksService(repo), repo };
};
const body = (...ids: string[]): any => ({
  id: 'w1',
  name: 'n',
  url: 'https://example.com',
  integrations: ids.map((id) => ({ id })),
});

describe('WebhooksService', () => {
  it('does not create a webhook through an update', async () => {
    const { service, repo } = build(null);
    await expect(
      (async () => (service as any).updateWebhook('org1', body()))()
    ).rejects.toMatchObject({ status: 404 });
    expect(repo.createWebhook).not.toHaveBeenCalled();
  });

  it('refuses a channel of another workspace', async () => {
    const { service, repo } = build();
    await expect(
      (async () => service.createWebhook('org1', body('mine1', 'theirs')))()
    ).rejects.toMatchObject({ status: 400 });
    expect(repo.createWebhook).not.toHaveBeenCalled();
  });

  it('saves its own channels, on create and on update', async () => {
    const { service, repo } = build({ id: 'w1' });
    await service.createWebhook('org1', body('mine1', 'mine2'));
    await service.updateWebhook('org1', body());
    expect(repo.createWebhook).toHaveBeenCalledTimes(2);
  });
});
