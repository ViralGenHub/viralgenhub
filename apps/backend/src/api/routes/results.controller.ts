import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { OutcomesService } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.service';
import { FollowupsService } from '@gitroom/nestjs-libraries/database/prisma/outcomes/followups.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import {
  GetResultsDto,
  GetWinsDto,
} from '@gitroom/nestjs-libraries/dtos/outcomes/get.results.dto';
import { FollowupDto } from '@gitroom/nestjs-libraries/dtos/outcomes/followup.dto';

// Results (per-post numbers at 1 h, 24 h, 72 h, 7 d). Any role may read and
// follow up (same right as creating a post); the organization always comes
// from the session, never from the request.
@ApiTags('Results')
@Controller('/results')
export class ResultsController {
  constructor(
    private _outcomesService: OutcomesService,
    private _followupsService: FollowupsService,
    private _engineFeatures: EngineFeatures
  ) {}

  private guard(org: Organization, user: User) {
    if (!this._engineFeatures.isEnabled('results', org, user)) {
      throw new HttpException({ code: 'engine_feature_off' }, 403);
    }
  }

  @Get('/')
  getResults(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: GetResultsDto
  ) {
    this.guard(org, user);
    return this._outcomesService.getResults(org.id, query);
  }

  @Get('/wins')
  getWins(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: GetWinsDto
  ) {
    this.guard(org, user);
    return this._outcomesService.getWins(org.id, query.days || 7);
  }

  @Post('/:postId/followups')
  createFollowup(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('postId') postId: string,
    @Body() body: FollowupDto
  ) {
    this.guard(org, user);
    return this._followupsService.create(org.id, postId, body);
  }
}
