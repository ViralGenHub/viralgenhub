import { Body, Controller, Get, HttpException, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { PageTidyService } from '@gitroom/nestjs-libraries/database/prisma/comments/page.tidy.service';
import { isCompanionEnabled } from '@gitroom/nestjs-libraries/services/companion.features';
import { SyncCommentsDto } from '@gitroom/nestjs-libraries/dtos/comments.dto';
import { TidyBatchDto } from '@gitroom/nestjs-libraries/dtos/page.tidy.dto';

// Old low-result Facebook Page posts. Hiding (never deleting) happens only for
// a batch a workspace owner or admin approved.
@ApiTags('Page tidy-up')
@Controller('/page-tidy')
export class PageTidyController {
  constructor(private _pageTidyService: PageTidyService) {}

  private guard(org: Organization, change = false) {
    if (!isCompanionEnabled('page_tidy', org as any)) {
      throw new HttpException({ code: 'feature_off' }, 403);
    }
    const role = (org as any).users?.[0]?.role;
    if (change && role !== 'ADMIN' && role !== 'SUPERADMIN') {
      throw new HttpException({ code: 'admin_only' }, 403);
    }
  }

  @Get('/')
  check(@GetOrgFromRequest() org: Organization, @Query() query: SyncCommentsDto) {
    this.guard(org);
    return this._pageTidyService.check(org.id, query.integrationId);
  }

  @Post('/hide')
  hide(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: TidyBatchDto
  ) {
    this.guard(org, true);
    return this._pageTidyService.hide(org.id, user.id, body.integrationId, body.postIds);
  }

  @Post('/unhide')
  unhide(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: TidyBatchDto
  ) {
    this.guard(org, true);
    return this._pageTidyService.unhide(org.id, user.id, body.integrationId, body.postIds);
  }
}
