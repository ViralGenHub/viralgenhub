import {
  Body,
  Controller,
  ForbiddenException,
  HttpException,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import * as Sentry from '@sentry/nestjs';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { HookService } from '@gitroom/nestjs-libraries/database/prisma/hooks/hook.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import { HOOKS_MAX_PER_CALL } from '@gitroom/nestjs-libraries/dtos/hooks/hook.dto';

// Engine to ViralGenHub: hook templates. Same credential as the ideas push
// (the org API key in the raw Authorization header).
// TODO(agents): same agent-key policy as ideas once vgh/connected-agents lands.
@ApiTags('Public API')
@Controller('/public/v1')
export class PublicHooksController {
  constructor(
    private _hookService: HookService,
    private _engineFeatures: EngineFeatures
  ) {}

  @Post('/hooks')
  async push(
    @GetOrgFromRequest() org: Organization,
    // untyped on purpose: items are validated one by one so a bad item is
    // skipped, not the batch
    @Body() rawBody: any
  ) {
    Sentry.metrics.count('public_api-request', 1);
    if (!this._engineFeatures.isEnabled('ideas', org as any)) {
      throw new ForbiddenException({ code: 'engine_feature_off' });
    }
    const hooks = rawBody?.hooks;
    if (!Array.isArray(hooks)) {
      throw new HttpException({ code: 'hooks_array_required' }, 422);
    }
    if (hooks.length > HOOKS_MAX_PER_CALL) {
      throw new HttpException(
        { code: 'too_many_hooks', max: HOOKS_MAX_PER_CALL },
        422
      );
    }
    return this._hookService.upsertBatch(org.id, hooks);
  }
}
