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
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';
import { IdeaWorkspacesService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.workspaces.service';
import { PermissionsService } from '@gitroom/backend/services/auth/permissions/permissions.service';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import {
  ApproveIdeaDto,
  GetWorkspaceIdeasDto,
  IdeaFeedbackDto,
  SendIdeaDto,
  UpdateIdeaDto,
} from '@gitroom/nestjs-libraries/dtos/ideas/idea.dto';

// Ideas across the signed-in user's workspaces. Unlike /ideas, the workspace
// comes from the path, so every route checks membership and the Ideas feature
// for THAT workspace (404 workspace_not_found otherwise) before anything else.
// The session's own workspace is never used here.
@ApiTags('Ideas')
@Controller('/idea-workspaces')
export class IdeaWorkspacesController {
  constructor(
    private _workspaces: IdeaWorkspacesService,
    private _ideaService: IdeaService,
    private _permissions: PermissionsService
  ) {}

  @Get('/')
  async workspaces(@GetUserFromRequest() user: User) {
    return this._workspaces.workspaces(user);
  }

  @Get('/ideas')
  async list(
    @GetUserFromRequest() user: User,
    @Query() query: GetWorkspaceIdeasDto
  ) {
    return this._workspaces.list(user, query);
  }

  @Get('/:workspaceId/warnings')
  async warnings(
    @GetUserFromRequest() user: User,
    @Param('workspaceId') workspaceId: string
  ) {
    return this._workspaces.warnings(user, workspaceId);
  }

  @Patch('/:workspaceId/ideas/:id')
  async update(
    @GetUserFromRequest() user: User,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: UpdateIdeaDto
  ) {
    const org = await this._workspaces.require(user, workspaceId);
    return this._ideaService.updateStatus(org.id, id, body);
  }

  // drafts only, as on /ideas. It also needs what making a post needs: room in
  // that workspace's monthly post allowance, for this person's role there
  @Post('/:workspaceId/ideas/:id/approve')
  async approve(
    @GetUserFromRequest() user: User,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: ApproveIdeaDto
  ) {
    const org = await this._workspaces.require(user, workspaceId);
    const create: [AuthorizationActions, Sections] = [
      AuthorizationActions.Create,
      Sections.POSTS_PER_MONTH,
    ];
    const ability = await this._permissions.check(
      org.id,
      org.createdAt,
      org.users[0].role,
      [create]
    );
    if (!ability.can(...create)) {
      // not 402: its pop-up offers billing for the workspace on screen
      throw new ForbiddenException({ code: 'plan_post_limit' });
    }
    const warning = await this._workspaces.warning(user, org.id, id);
    const result = await this._ideaService.approve(org.id, user, id, body);
    return { ...result, warning };
  }

  @Post('/:workspaceId/ideas/:id/feedback')
  async feedback(
    @GetUserFromRequest() user: User,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: IdeaFeedbackDto
  ) {
    const org = await this._workspaces.require(user, workspaceId);
    return this._ideaService.feedback(org.id, id, body.kind);
  }

  @Post('/:workspaceId/ideas/:id/send')
  async send(
    @GetUserFromRequest() user: User,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: SendIdeaDto
  ) {
    return this._workspaces.send(user, workspaceId, id, body.targetWorkspaceId);
  }
}
