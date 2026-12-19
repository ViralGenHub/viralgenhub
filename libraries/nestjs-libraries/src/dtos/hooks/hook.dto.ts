import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  Max,
  Min,
  validate,
} from 'class-validator';
import { plainToInstance, Type } from 'class-transformer';

export const HOOKS_MAX_PER_CALL = 200;

// https only, no whitespace, at most 500 chars
const HTTPS_URL = /^https:\/\/[^\s]+$/;

// One hook pushed by the engine. A hook is a reusable opening-line template
// in our own words with [blanks], never a quote of someone's video.
export class HookItemDto {
  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  externalId: string;

  @IsString()
  @Length(3, 160)
  formula: string;

  @IsString()
  @Length(1, 40)
  @Matches(/^[a-z_]+$/)
  category: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  whyItWorks?: string;

  @IsString()
  @Length(1, 30)
  platform: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(HTTPS_URL)
  exampleUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(HTTPS_URL)
  exampleThumbnailUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  exampleChannel?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  bestOutlier?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  timesSeen?: number;

  @IsOptional()
  @IsISO8601()
  lastSeenAt?: string;
}

export type HookReject = { externalId: string; reason: string };

// Validates each item on its own: a bad item is skipped, not the whole batch.
export const validateHookItems = async (
  raw: unknown
): Promise<{ valid: HookItemDto[]; errors: HookReject[] }> => {
  const valid: HookItemDto[] = [];
  const errors: HookReject[] = [];
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  for (const item of list) {
    const externalId =
      item && typeof item.externalId === 'string'
        ? item.externalId.slice(0, 64)
        : '';
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push({ externalId, reason: 'not_an_object' });
      continue;
    }
    const inst = plainToInstance(HookItemDto, item);
    const problems = await validate(inst, {
      whitelist: true,
      forbidNonWhitelisted: false,
    });
    if (problems.length) {
      // field names only, never the offending value
      errors.push({
        externalId,
        reason: 'invalid_' + problems.map((p) => p.property).join(','),
      });
      continue;
    }
    if (seen.has(inst.externalId)) {
      errors.push({ externalId, reason: 'duplicate_in_batch' });
      continue;
    }
    seen.add(inst.externalId);
    valid.push(inst);
  }
  return { valid, errors };
};

export class GetHooksDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  platform?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  saved?: string;

  @IsOptional()
  @IsIn(['outlier', 'seen', 'recent'])
  sort?: 'outlier' | 'seen' | 'recent';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @IsString()
  cursor?: string;
}

export class UpdateHookDto {
  @IsBoolean()
  saved: boolean;
}
