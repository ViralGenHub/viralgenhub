import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import {
  ApproveIdeaDto,
  GetIdeasDto,
  IdeaFeedbackDto,
  UpdateIdeaDto,
} from '@gitroom/nestjs-libraries/dtos/ideas/idea.dto';
import { PermissionsService } from '@gitroom/backend/services/auth/permissions/permissions.service';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';

// Internal routes for the Ideas board. The org always comes from the session,
// never from the body or the query. Hiding the menu item is not the control:
// every route answers 403 engine_feature_off when the feature is off.
@ApiTags('Ideas')
@Controller('/ideas')
export class IdeasController {
  constructor(
    private _ideaService: IdeaService,
    private _engineFeatures: EngineFeatures,
    private _permissions: PermissionsService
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
    @Query() query: GetIdeasDto
  ) {
    this.gate(org, user);
    return this._ideaService.list(org.id, query, true);
  }

  @Get('/:id')
  async get(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    this.gate(org, user);
    return this._ideaService.get(org.id, id);
  }

  @Patch('/:id')
  async update(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: UpdateIdeaDto
  ) {
    this.gate(org, user);
    return this._ideaService.updateStatus(org.id, id, body);
  }

  @Post('/:id/approve')
  async approve(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: ApproveIdeaDto
  ) {
    this.gate(org, user);
    // drafts are posts: they need room in the monthly allowance, as on
    // /idea-workspaces. Not a 402, so the board can say why in words
    const create: [AuthorizationActions, Sections] = [
      AuthorizationActions.Create,
      Sections.POSTS_PER_MONTH,
    ];
    const ability = await this._permissions.check(
      org.id,
      org.createdAt,
      // @ts-ignore - the session's own membership comes with the organization
      org.users[0].role,
      [create]
    );
    if (!ability.can(...create)) {
      throw new ForbiddenException({ code: 'plan_post_limit' });
    }
    return this._ideaService.approve(org.id, user, id, body);
  }

  @Post('/:id/feedback')
  async feedback(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: IdeaFeedbackDto
  ) {
    this.gate(org, user);
    return this._ideaService.feedback(org.id, id, body.kind);
  }
}
