import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsDefined,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
  validate,
  ValidationError,
} from 'class-validator';
import { plainToInstance, Type } from 'class-transformer';
import { UnprocessableEntityException } from '@nestjs/common';

export const IDEA_FORMAT_CLASSES = [
  'text',
  'card',
  'short_loop',
  'short_other',
  'medium',
  'long',
  'unknown',
] as const;
export const IDEA_CONTRACT_STATUSES = [
  'new',
  'approved',
  'dropped',
  'made',
  'posted',
] as const;

const HTTP_URL = /^https?:\/\/[^\s]+$/i;

// Our own summary and a link only: there is deliberately no title, transcript,
// caption or description field, and forbidNonWhitelisted rejects them (YouTube
// 30-day text rule).
export class IdeaSourceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  platform: string;

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsString()
  @MaxLength(2000)
  @Matches(HTTP_URL)
  url: string | null;

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsString()
  @MaxLength(200)
  channel: string | null;

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsNumber()
  outlier_score: number | null;

  @IsOptional()
  @IsNumber()
  percentile?: number | null;

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsDateString()
  published: string | null;
}

export class IdeaTargetPlatformDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  platform: string;

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsNumber()
  @Min(0)
  @Max(1)
  transfer_prob: number | null;

  @IsInt()
  @Min(0)
  n: number;

  @IsString()
  @MaxLength(300)
  note: string;
}

export class IdeaProvenanceDto {
  @IsString()
  @MaxLength(100)
  engine: string;

  @IsDateString()
  generated_at: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  opportunity_computed_at?: string | null;

  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  inputs: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  topic_source?: string;
}

// Idea contract v1 (OutlierEngine sources/idea_contract.schema.json)
export class IdeaContractV1Dto {
  @IsIn([1])
  contract_version: number;

  @IsString()
  @Matches(/^oe_[a-z0-9_]+_[a-z]+_[0-9a-f]{10}$/)
  @MaxLength(200)
  id: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  brand: string;

  @IsDateString()
  created: string;

  @IsOptional()
  @IsDateString()
  status_changed?: string | null;

  @IsDefined()
  @ValidateNested()
  @Type(() => IdeaSourceDto)
  source: IdeaSourceDto;

  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  why: string[];

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsNumber()
  @Min(0)
  @Max(1)
  score: number | null;

  // {name: {value, weight, reason}}; shape checked in checkFactors()
  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsObject()
  factors: Record<string, { value: number; weight: number; reason: string }> | null;

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsDateString()
  expires_at: string | null;

  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => IdeaTargetPlatformDto)
  target_platforms: IdeaTargetPlatformDto[];

  @IsIn(IDEA_FORMAT_CLASSES as unknown as string[])
  format_class: (typeof IDEA_FORMAT_CLASSES)[number];

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsString()
  @MaxLength(300)
  blueprint_ref: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  topic: string;

  @ValidateIf((_, v) => v !== null)
  @IsDefined()
  @IsString()
  @MaxLength(300)
  claim: string | null;

  @IsIn(IDEA_CONTRACT_STATUSES as unknown as string[])
  status: (typeof IDEA_CONTRACT_STATUSES)[number];

  @IsDefined()
  @ValidateNested()
  @Type(() => IdeaProvenanceDto)
  provenance: IdeaProvenanceDto;
}

const fieldPaths = (errors: ValidationError[], prefix = ''): string[] =>
  errors.flatMap((e) => {
    const path = prefix ? `${prefix}.${e.property}` : e.property;
    return e.children?.length
      ? fieldPaths(e.children, path)
      : [path];
  });

const checkFactors = (factors: any): string | null => {
  if (factors === null || factors === undefined) {
    return null;
  }
  const keys = Object.keys(factors);
  if (keys.length > 12) {
    return 'factors';
  }
  for (const k of keys) {
    const f = factors[k];
    if (
      !f ||
      typeof f !== 'object' ||
      typeof f.value !== 'number' ||
      typeof f.weight !== 'number' ||
      typeof f.reason !== 'string' ||
      f.reason.length > 300 ||
      Object.keys(f).length !== 3
    ) {
      return `factors.${k.slice(0, 40)}`;
    }
  }
  return null;
};

export const IDEAS_BATCH_MAX = 50;

// Validates one contract object or {ideas:[...]} (max 50). Errors name the
// field only, never echo a value (no source text is kept in logs or replies).
// Done by hand rather than through the global pipe, which strips unknown keys
// instead of rejecting them.
export const parseIdeaContracts = async (
  body: any
): Promise<IdeaContractV1Dto[]> => {
  const items: any[] = Array.isArray(body?.ideas)
    ? body.ideas
    : body && typeof body === 'object'
    ? [body]
    : [];
  if (!items.length) {
    throw new UnprocessableEntityException({
      code: 'invalid_idea',
      field: 'body',
    });
  }
  if (items.length > IDEAS_BATCH_MAX) {
    throw new UnprocessableEntityException({
      code: 'too_many_ideas',
      field: 'ideas',
    });
  }
  const out: IdeaContractV1Dto[] = [];
  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object') {
      throw new UnprocessableEntityException({
        code: 'invalid_idea',
        field: `ideas[${i}]`,
      });
    }
    if (raw.contract_version !== 1) {
      throw new UnprocessableEntityException({
        code: 'unsupported_contract_version',
        field: 'contract_version',
      });
    }
    const dto = plainToInstance(IdeaContractV1Dto, raw);
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
    });
    const fields = fieldPaths(errors);
    const bad = checkFactors(raw.factors);
    if (bad) {
      fields.push(bad);
    }
    if (fields.length) {
      throw new UnprocessableEntityException({
        code: 'invalid_idea',
        field: fields[0],
        index: i,
      });
    }
    out.push(dto);
  }
  return out;
};
