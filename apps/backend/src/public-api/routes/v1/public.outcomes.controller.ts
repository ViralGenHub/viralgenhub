import { Controller, Get, HttpException, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import * as Sentry from '@sentry/nestjs';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { OutcomesService } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import { GetOutcomesDto } from '@gitroom/nestjs-libraries/dtos/outcomes/get.results.dto';

// Read-only numbers of the key's own organization, for the outlier engine's
// collector. Never writes, never reaches another organization.
@ApiTags('Public API')
@Controller('/public/v1/outcomes')
export class PublicOutcomesController {
  constructor(
    private _outcomesService: OutcomesService,
    private _engineFeatures: EngineFeatures
  ) {}

  private guard(org: Organization) {
    if (!this._engineFeatures.isEnabled('results', org)) {
      throw new HttpException({ code: 'engine_feature_off' }, 403);
    }
  }

  @Get('/')
  list(@GetOrgFromRequest() org: Organization, @Query() query: GetOutcomesDto) {
    Sentry.metrics.count('public_api-request', 1);
    this.guard(org);
    return this._outcomesService.listPublic(org.id, query);
  }

  @Get('/:postId')
  one(@GetOrgFromRequest() org: Organization, @Param('postId') postId: string) {
    Sentry.metrics.count('public_api-request', 1);
    this.guard(org);
    return this._outcomesService.listPublic(org.id, { postId, limit: 4 });
  }
}
