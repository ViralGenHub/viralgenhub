import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';

@Injectable()
@Activity()
export class IdeaPurgeActivity {
  constructor(private _ideaService: IdeaService) {}

  // Clears YouTube-derived data from ideas not synced for 30 days
  @ActivityMethod()
  async purgeStaleIdeas() {
    return this._ideaService.purgeStaleIdeas();
  }
}
