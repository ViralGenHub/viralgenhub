import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import * as Sentry from '@sentry/nestjs';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import { parseIdeaContracts } from '@gitroom/nestjs-libraries/dtos/ideas/idea.contract.v1.dto';
import { GetIdeasDto } from '@gitroom/nestjs-libraries/dtos/ideas/idea.dto';

// Engine to ViralGenHub. For now the org API key is the only credential.
// TODO(agents): once vgh/connected-agents lands, require an agent key at level
// >= draft_only for POST/PATCH (AgentPolicyService.authorise(agent,'idea_write'))
// and let read_only agents use GET only. Three call sites below.
@ApiTags('Public API')
@Controller('/public/v1')
export class PublicIdeasController {
  constructor(
    private _ideaService: IdeaService,
    private _engineFeatures: EngineFeatures
  ) {}

  private gate(org: Organization) {
    if (!this._engineFeatures.isEnabled('ideas', org as any)) {
      throw new ForbiddenException({ code: 'engine_feature_off' });
    }
  }

  @Post('/ideas')
  async push(
    @GetOrgFromRequest() org: Organization,
    // untyped on purpose: parseIdeaContracts rejects unknown keys with 422,
    // which the global pipe (whitelist only) would silently strip instead
    @Body() rawBody: any
  ) {
    Sentry.metrics.count('public_api-request', 1);
    this.gate(org);
    // TODO(agents): AgentPolicyService.authorise(agent, 'idea_write')
    const contracts = await parseIdeaContracts(rawBody);
    return { results: await this._ideaService.upsertContracts(org.id, contracts) };
  }

  @Get('/ideas')
  async list(
    @GetOrgFromRequest() org: Organization,
    @Query() query: GetIdeasDto
  ) {
    Sentry.metrics.count('public_api-request', 1);
    this.gate(org);
    return this._ideaService.list(org.id, query);
  }

  @Patch('/ideas/:id')
  async update(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() rawBody: any
  ) {
    Sentry.metrics.count('public_api-request', 1);
    this.gate(org);
    // TODO(agents): AgentPolicyService.authorise(agent, 'idea_write')
    const status = String(rawBody?.status || '').toLowerCase();
    if (status === 'approved') {
      throw new ForbiddenException({ code: 'approve_requires_user' });
    }
    if (!['made', 'posted', 'dropped'].includes(status)) {
      throw new HttpException({ code: 'invalid_status' }, 422);
    }
    return this._ideaService.updateStatusFromAgent(org.id, id, status);
  }
}
