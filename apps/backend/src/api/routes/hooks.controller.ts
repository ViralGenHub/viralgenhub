import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { HookService } from '@gitroom/nestjs-libraries/database/prisma/hooks/hook.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import {
  GetHooksDto,
  UpdateHookDto,
} from '@gitroom/nestjs-libraries/dtos/hooks/hook.dto';

// Internal routes for the Hook library. Same gate as the Ideas board: the org
// comes from the session and every route answers 403 when the feature is off.
@ApiTags('Hooks')
@Controller('/hooks')
export class HooksController {
  constructor(
    private _hookService: HookService,
    private _engineFeatures: EngineFeatures
  ) {}

  private gate(org: Organization, user: User) {
    if (!this._engineFeatures.isEnabled('ideas', org as any, user)) {
      throw new ForbiddenException({ code: 'engine_feature_off' });
    }
  }

  @Get('/')
  async list(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query() query: GetHooksDto
  ) {
    this.gate(org, user);
    return this._hookService.list(org.id, query);
  }

  @Patch('/:id')
  async update(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: UpdateHookDto
  ) {
    this.gate(org, user);
    return this._hookService.setSaved(org.id, id, body.saved);
  }
}
