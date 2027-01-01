import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { WebhooksRepository } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.repository';
import {
  UpdateDto,
  WebhooksDto,
} from '@gitroom/nestjs-libraries/dtos/webhooks/webhooks.dto';

@Injectable()
export class WebhooksService {
  constructor(private _webhooksRepository: WebhooksRepository) {}

  getTotal(orgId: string) {
    return this._webhooksRepository.getTotal(orgId);
  }

  getWebhooks(orgId: string) {
    return this._webhooksRepository.getWebhooks(orgId);
  }

  async createWebhook(orgId: string, body: WebhooksDto) {
    await this.assertOwnIntegrations(orgId, body);
    return this._webhooksRepository.createWebhook(orgId, body);
  }

  // the plan limit is checked when a webhook is created, so an update only
  // changes a webhook the workspace already has
  async updateWebhook(orgId: string, body: UpdateDto) {
    if (!(await this._webhooksRepository.getWebhook(orgId, body.id))) {
      throw new NotFoundException('Webhook not found');
    }

    return this.createWebhook(orgId, body);
  }

  private async assertOwnIntegrations(orgId: string, body: WebhooksDto) {
    if (!Array.isArray(body.integrations)) {
      throw new BadRequestException('Invalid channels');
    }
    const ids = [...new Set(body.integrations.map((i) => i?.id))];
    if (
      ids.some((id) => typeof id !== 'string') ||
      (ids.length &&
        (await this._webhooksRepository.countOwnIntegrations(orgId, ids)) !==
          ids.length)
    ) {
      throw new BadRequestException('Invalid channels');
    }
  }

  deleteWebhook(orgId: string, id: string) {
    return this._webhooksRepository.deleteWebhook(orgId, id);
  }
}
