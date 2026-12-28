import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export const IDEA_STATUS_VALUES = [
  'new',
  'approved',
  'made',
  'posted',
  'dropped',
] as const;
export const IDEA_DROP_REASONS = [
  'off_niche',
  'covered',
  'slow',
  'other',
] as const;

export class GetIdeasDto {
  @IsOptional()
  @IsIn(IDEA_STATUS_VALUES as unknown as string[])
  status?: (typeof IDEA_STATUS_VALUES)[number];

  @IsOptional()
  @IsString()
  customer?: string;

  @IsOptional()
  @IsString()
  platform?: string;

  @IsOptional()
  @IsIn(['more'])
  feedback?: 'more';

  @IsOptional()
  @IsIn(['score', 'expiry'])
  sort?: 'score' | 'expiry';

  @IsOptional()
  @IsISO8601()
  changedSince?: string;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

// the list across the user's workspaces; `customer` belongs to one workspace
// and is ignored there
export class GetWorkspaceIdeasDto extends GetIdeasDto {
  @IsOptional()
  @IsString()
  workspace?: string;
}

export class SendIdeaDto {
  @IsString()
  targetWorkspaceId: string;
}

export class UpdateIdeaDto {
  @IsIn(IDEA_STATUS_VALUES as unknown as string[])
  status: (typeof IDEA_STATUS_VALUES)[number];

  @IsOptional()
  @IsIn(IDEA_DROP_REASONS as unknown as string[])
  reason?: (typeof IDEA_DROP_REASONS)[number];
}

// Public API: an agent may only move an idea to these (never "approved")
export class UpdateIdeaPublicDto {
  @IsString()
  status: string;
}

export class ApproveIdeaDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  integrationIds?: string[];

  @IsOptional()
  @IsISO8601()
  publishDate?: string;

  @IsOptional()
  @IsBoolean()
  force?: boolean;
}

export class IdeaFeedbackDto {
  @IsIn(['more'])
  kind: 'more';
}
