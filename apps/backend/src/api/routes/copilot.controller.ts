import {
  Logger,
  Controller,
  Get,
  Post,
  Req,
  Res,
  Query,
  Param,
} from '@nestjs/common';
import {
  CopilotRuntime,
  copilotRuntimeNodeHttpEndpoint,
} from '@copilotkit/runtime';
import {
  aiTextEnabled,
  copilotServiceAdapter,
} from '@gitroom/nestjs-libraries/ai/ai.config';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { Organization } from '@prisma/client';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { MastraAgent } from '@ag-ui/mastra';
import { MastraService } from '@gitroom/nestjs-libraries/chat/mastra.service';
import { Request, Response } from 'express';
import { RequestContext } from '@mastra/core/di';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
  SubscriptionException,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { PermissionsService } from '@gitroom/backend/services/auth/permissions/permissions.service';

export type ChannelsContext = {
  integrations: string;
  organization: string;
  ui: string;
};

// the copilot runtime writes its own CORS headers on the response, keep them aligned with main.ts
const copilotCors = () => ({
  origin: [
    process.env.FRONTEND_URL,
    'http://localhost:6274',
    ...(process.env.MAIN_URL ? [process.env.MAIN_URL] : []),
  ],
  credentials: !process.env.NOT_SECURED,
});

// By default the runtime copies the browser's Authorization and X-* headers onto
// the request to the AI provider. The provider needs none of them, and a copied
// Authorization header replaces our own key there.
const FORWARD_NO_HEADERS = { deny: ['authorization'], denyPrefixes: ['x-'] };

// The app mounts CopilotKit on every page, for every plan, and it first asks the
// runtime to describe itself. That calls no model. Everything else does.
const isRuntimeInfo = (body: any) =>
  body?.method === 'info' &&
  Object.keys(body).every((key) => ['method', 'params', 'body'].includes(key));

@Controller('/copilot')
export class CopilotController {
  constructor(
    private _subscriptionService: SubscriptionService,
    private _mastraService: MastraService,
    private _permissionsService: PermissionsService
  ) {}
  @Post('/chat')
  async chatAgent(
    @Req() req: Request,
    @Res() res: Response,
    @GetOrgFromRequest() organization: Organization
  ) {
    if (!isRuntimeInfo(req.body)) {
      await this.assertPlanHasAI(organization);
    }

    if (!aiTextEnabled()) {
      Logger.warn(
        'AI text provider key not set, chat functionality will not work'
      );
      // ViralGenHub: answer now instead of leaving the request open until the
      // proxy times out (60 s per page load, then a 504 in the browser console)
      res.status(503).json({ error: 'AI features are not enabled' });
      return;
    }

    const copilotRuntimeHandler = copilotRuntimeNodeHttpEndpoint({
      endpoint: '/copilot/chat',
      cors: copilotCors(),
      runtime: new CopilotRuntime({ forwardHeaders: FORWARD_NO_HEADERS }),
      serviceAdapter: copilotServiceAdapter(),
    });

    return copilotRuntimeHandler(req, res);
  }

  private async assertPlanHasAI(organization: Organization) {
    const ability = await this._permissionsService.check(
      organization.id,
      organization.createdAt,
      // @ts-ignore added by the auth middleware
      organization.users[0].role,
      [[AuthorizationActions.Create, Sections.AI]]
    );
    if (!ability.can(AuthorizationActions.Create, Sections.AI)) {
      throw new SubscriptionException({
        action: AuthorizationActions.Create,
        section: Sections.AI,
      });
    }
  }

  @Post('/agent')
  @CheckPolicies([AuthorizationActions.Create, Sections.AI])
  async agent(
    @Req() req: Request,
    @Res() res: Response,
    @GetOrgFromRequest() organization: Organization
  ) {
    if (!aiTextEnabled()) {
      Logger.warn(
        'AI text provider key not set, chat functionality will not work'
      );
      // ViralGenHub: answer now instead of leaving the request open until the
      // proxy times out (60 s per page load, then a 504 in the browser console)
      res.status(503).json({ error: 'AI features are not enabled' });
      return;
    }
    const mastra = await this._mastraService.mastra();
    const requestContext = new RequestContext<ChannelsContext>();
    requestContext.set(
      'integrations',
      req?.body?.body?.forwardedProps?.integrations || []
    );

    requestContext.set('organization', JSON.stringify(organization));
    requestContext.set('ui', 'true');

    const agents = MastraAgent.getLocalAgents({
      resourceId: organization.id,
      mastra,
      requestContext: requestContext as any,
    });

    const runtime = new CopilotRuntime({
      agents,
      forwardHeaders: FORWARD_NO_HEADERS,
    });

    const copilotRuntimeHandler = copilotRuntimeNodeHttpEndpoint({
      endpoint: '/copilot/agent',
      cors: copilotCors(),
      runtime,
      serviceAdapter: copilotServiceAdapter(),
    });

    return copilotRuntimeHandler(req, res);
  }

  @Get('/credits')
  calculateCredits(
    @GetOrgFromRequest() organization: Organization,
    @Query('type')
    type: 'ai_images' | 'ai_videos' | 'clipping_minutes'
  ) {
    return this._subscriptionService.checkCredits(
      organization,
      type || 'ai_images'
    );
  }

  @Get('/:thread/list')
  @CheckPolicies([AuthorizationActions.Create, Sections.AI])
  async getMessagesList(
    @GetOrgFromRequest() organization: Organization,
    @Param('thread') threadId: string
  ): Promise<any> {
    const mastra = await this._mastraService.mastra();
    const memory = await mastra.getAgent('postiz').getMemory();
    try {
      return await memory.recall({
        resourceId: organization.id,
        threadId,
      });
    } catch (err) {
      Logger.warn(`Could not recall messages for thread ${threadId}: ${err}`);
      return { messages: [] };
    }
  }

  @Get('/list')
  @CheckPolicies([AuthorizationActions.Create, Sections.AI])
  async getList(@GetOrgFromRequest() organization: Organization) {
    const mastra = await this._mastraService.mastra();
    const memory = await mastra.getAgent('postiz').getMemory();
    const list = await memory.listThreads({
      filter: { resourceId: organization.id },
      perPage: 100000,
      page: 0,
      orderBy: { field: 'createdAt', direction: 'DESC' },
    });

    return {
      threads: list.threads.map((p) => ({
        id: p.id,
        title: p.title,
      })),
    };
  }
}
