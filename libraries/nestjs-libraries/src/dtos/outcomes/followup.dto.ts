import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional } from 'class-validator';

export const FOLLOWUP_KINDS = [
  'plug_reply',
  'cross_post',
  'sequel_idea',
  'repeat',
] as const;
export type FollowupKind = (typeof FOLLOWUP_KINDS)[number];
export const REPEAT_DAYS = [7, 14, 30, 60, 90];

export class FollowupDto {
  @IsIn(FOLLOWUP_KINDS as unknown as string[])
  kind: FollowupKind;

  // only for kind "repeat"
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn(REPEAT_DAYS)
  days?: number;
}
