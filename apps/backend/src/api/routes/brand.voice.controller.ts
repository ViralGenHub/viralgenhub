import { Body, Controller, Get, HttpException, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { BrandVoiceService } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.service';
import { BrandVoiceDto } from '@gitroom/nestjs-libraries/dtos/brand.voice.dto';
import { isCompanionEnabled } from '@gitroom/nestjs-libraries/services/companion.features';

// Same gate as the comments inbox, its only user so far. The organization
// always comes from the session.
@ApiTags('Brand voice')
@Controller('/brand-voice')
export class BrandVoiceController {
  constructor(private _brandService: BrandVoiceService) {}

  private guard(org: Organization) {
    if (!isCompanionEnabled('comments', org as any)) {
      throw new HttpException({ code: 'feature_off' }, 403);
    }
  }

  @Get('/')
  get(@GetOrgFromRequest() org: Organization) {
    this.guard(org);
    return this._brandService.get(org.id);
  }

  // replies may be drafted from these facts, so only an owner or admin sets them
  @Post('/')
  save(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: BrandVoiceDto
  ) {
    this.guard(org);
    const role = (org as any).users?.[0]?.role;
    if (role !== 'ADMIN' && role !== 'SUPERADMIN') {
      throw new HttpException({ code: 'admin_only' }, 403);
    }
    return this._brandService.save(org.id, user.id, body);
  }
}
