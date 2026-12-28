import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { COMMENT_CATEGORIES } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.rules';

export class GetCommentsDto {
  @IsOptional()
  @IsString()
  integrationId?: string;

  @IsOptional()
  @IsIn(COMMENT_CATEGORIES)
  category?: string;
}

export class SyncCommentsDto {
  @IsString()
  @MaxLength(100)
  integrationId: string;
}

export class ReplyCommentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  text: string;

  // send another reply to a comment that already has one
  @IsOptional()
  @IsBoolean()
  confirm?: boolean;
}

export class AutoChannelDto {
  @IsString()
  @MaxLength(100)
  integrationId: string;

  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsBoolean()
  hitMode?: boolean;
}
