import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';

@Injectable()
@Activity()
export class CommentsActivity {
  constructor(private _commentsService: CommentsService) {}

  // Stored comment text older than 30 days is deleted.
  @ActivityMethod()
  async purgeComments() {
    return this._commentsService.purge();
  }
}
