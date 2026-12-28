import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { CommentAutoService } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.auto.service';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';

@Injectable()
@Activity()
export class CommentsActivity {
  constructor(
    private _commentsService: CommentsService,
    private _autoService: CommentAutoService
  ) {}

  // Stored comment text older than 30 days is deleted.
  @ActivityMethod()
  async purgeComments() {
    return this._commentsService.purge();
  }

  // Does nothing unless COMMENT_AUTO_ENABLED=true and a channel opted in.
  @ActivityMethod()
  async runAutoReplies() {
    return this._autoService.run();
  }
}
