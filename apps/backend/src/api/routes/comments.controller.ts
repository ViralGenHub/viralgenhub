import { Body, Controller, Get, HttpException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import {
  CompanionFeature,
  isCompanionEnabled,
  isInHouse,
  suggestionLimit,
} from '@gitroom/nestjs-libraries/services/companion.features';
import {
  AutoChannelDto,
  GetCommentsDto,
  ReplyCommentDto,
  SyncCommentsDto,
} from '@gitroom/nestjs-libraries/dtos/comments.dto';
import { CommentAutoService } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.auto.service';
import { AiSpendService } from '@gitroom/nestjs-libraries/database/prisma/ai-spend/ai.spend.service';
import { CommentSuggestService } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.suggest.service';

// Comments on the workspace's own published posts. The organization always
// comes from the session; the plan is checked on every route.
@ApiTags('Comments')
@Controller('/comments')
export class CommentsController {
  constructor(
    private _commentsService: CommentsService,
    private _suggestService: CommentSuggestService,
    private _autoService: CommentAutoService,
    private _spendService: AiSpendService
  ) {}

  private guard(org: Organization, feature: CompanionFeature = 'comments') {
    if (!isCompanionEnabled(feature, org as any)) {
      throw new HttpException({ code: 'feature_off' }, 403);
    }
  }

  @Get('/channels')
  channels(@GetOrgFromRequest() org: Organization) {
    this.guard(org);
    return this._commentsService.channels(org.id);
  }

  @Get('/')
  inbox(@GetOrgFromRequest() org: Organization, @Query() query: GetCommentsDto) {
    this.guard(org);
    return this._commentsService.inbox(org.id, query);
  }

  // what suggestions cost this month, for our own workspaces
  @Get('/usage')
  usage(@GetOrgFromRequest() org: Organization) {
    this.guard(org, 'suggestions');
    if (!isInHouse(org as any)) {
      throw new HttpException({ code: 'feature_off' }, 403);
    }
    return this._suggestService
      .deliveredThisMonth(org.id)
      .then((delivered) =>
        this._spendService.monthSummary(org.id, ['comment_sort', 'comment_draft'], delivered)
      );
  }

  @Post('/sync')
  sync(@GetOrgFromRequest() org: Organization, @Body() body: SyncCommentsDto) {
    this.guard(org);
    return this._commentsService.sync(org.id, body.integrationId);
  }

  @Get('/auto')
  autoStatus(@GetOrgFromRequest() org: Organization) {
    this.guard(org, 'auto');
    return this._autoService.status(org.id);
  }

  // Turning it on is for the workspace owner or an admin; anyone may turn it off.
  @Post('/auto')
  setAuto(@GetOrgFromRequest() org: Organization, @Body() body: AutoChannelDto) {
    this.guard(org, 'auto');
    const role = (org as any).users?.[0]?.role;
    if (body.enabled && role !== 'ADMIN' && role !== 'SUPERADMIN') {
      throw new HttpException({ code: 'admin_only' }, 403);
    }
    return this._autoService.setChannel(org.id, body);
  }

  @Post('/auto/off')
  autoOff(@GetOrgFromRequest() org: Organization) {
    this.guard(org, 'auto');
    return this._autoService.offAll(org.id);
  }

  @Post('/:id/reply')
  reply(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: ReplyCommentDto
  ) {
    this.guard(org);
    return this._commentsService.reply(org.id, user.id, id, body.text, body.confirm);
  }

  // Drafts only: a person still has to press send.
  @Post('/:id/suggest')
  suggest(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    this.guard(org);
    this.guard(org, 'suggestions');
    return this._suggestService.suggest(org.id, id, suggestionLimit(org as any));
  }

  @Post('/:id/like')
  like(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    this.guard(org);
    return this._commentsService.like(org.id, user.id, id);
  }
}
