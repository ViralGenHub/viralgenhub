import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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

// Contract v1.1 media fields. Hosts are allow-listed so an engine bug or a bad
// feed can never make the app iframe or hot-link an arbitrary site.
const EMBED_HOSTS = [
  'youtube.com',
  'www.youtube-nocookie.com',
  'tiktok.com',
  'instagram.com',
  'threads.net',
  'bsky.app',
];
const THUMB_HOST_RULES: RegExp[] = [
  /^i\.ytimg\.com$/,
  /^([a-z0-9-]+\.)*tiktokcdn[a-z0-9-]*\.com$/,
  /^([a-z0-9-]+\.)*cdninstagram\.com$/,
  /^([a-z0-9-]+\.)*fbcdn\.net$/,
  /^cdn\.bsky\.app$/,
];

const httpsHost = (u: unknown): string | null => {
  if (typeof u !== 'string' || u.length > 2000) {
    return null;
  }
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.hostname.toLowerCase()
      : null;
  } catch (err) {
    return null;
  }
};

export const isAllowedEmbedUrl = (u: unknown) => {
  const h = httpsHost(u);
  return (
    !!h && EMBED_HOSTS.some((d) => h === d || h.endsWith(`.${d}`))
  );
};

export const isAllowedThumbnailUrl = (u: unknown) => {
  const h = httpsHost(u);
  return !!h && THUMB_HOST_RULES.some((r) => r.test(h));
};

export const IDEA_SOUND_BALANCES = [
  'voice-led',
  'music-led',
  'even',
  'silent',
] as const;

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

  // v1.1, all optional. thumbnail_url is dropped (not rejected) when its host
  // is not allow-listed; embed_url is rejected (see parseIdeaContracts).
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  thumbnail_url?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  embed_url?: string | null;

  // The source's own title/caption: reference only, never our draft text.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  hook?: string | null;
}

export class IdeaSoundVoiceDto {
  @IsBoolean()
  present: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  style?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500)
  wpm?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  hook_line?: string | null;
}

export class IdeaSoundMusicDto {
  @IsBoolean()
  present: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  mood?: string | null;

  @IsOptional()
  @IsIn(['slow', 'mid', 'fast'])
  tempo?: 'slow' | 'mid' | 'fast' | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  genre?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  build_at_s?: number | null;
}

export class IdeaPlatformSoundDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Matches(HTTP_URL)
  url?: string | null;
}

export class IdeaSoundDto {
  @IsString()
  @MaxLength(90)
  summary: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => IdeaSoundVoiceDto)
  voice?: IdeaSoundVoiceDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => IdeaSoundMusicDto)
  music?: IdeaSoundMusicDto | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  sfx?: string | null;

  @IsOptional()
  @IsIn(IDEA_SOUND_BALANCES as unknown as string[])
  balance?: (typeof IDEA_SOUND_BALANCES)[number] | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => IdeaPlatformSoundDto)
  platform_sound?: IdeaPlatformSoundDto | null;
}

export class IdeaSectionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(12)
  name: string;

  @IsNumber()
  @Min(0)
  @Max(7200)
  start_s: number;

  @IsNumber()
  @Min(0)
  @Max(7200)
  end_s: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  purpose?: string | null;
}

// v1.1 optional: the engine's own-words reading of why the source video worked.
// Never carries the source's wording; the engine drops a formula that copies it.
export class IdeaAnalysisDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  hook_formula?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  belief?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reality?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  why_it_works?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  visual_hook?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => IdeaSectionDto)
  sections?: IdeaSectionDto[] | null;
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

export const ACCEPTED_CONTRACT_VERSIONS = [1, 1.1, '1.1', 2] as const;

// Idea contract v1 / v1.1 (OutlierEngine sources/idea_contract.schema.json)
export class IdeaContractV1Dto {
  // 1, or 1.1 / 2 (the engine sends 1.1 as the string "1.1")
  @IsIn(ACCEPTED_CONTRACT_VERSIONS as unknown as any[])
  contract_version: number | string;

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

  // v1.1, optional
  @IsOptional()
  @ValidateNested()
  @Type(() => IdeaSoundDto)
  sound?: IdeaSoundDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => IdeaAnalysisDto)
  analysis?: IdeaAnalysisDto | null;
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
    if (!(ACCEPTED_CONTRACT_VERSIONS as readonly any[]).includes(raw.contract_version)) {
      throw new UnprocessableEntityException({
        code: 'unsupported_contract_version',
        field: 'contract_version',
      });
    }
    // a thumbnail from a host we do not trust is dropped, not an error
    if (
      raw.source &&
      typeof raw.source === 'object' &&
      raw.source.thumbnail_url !== undefined &&
      raw.source.thumbnail_url !== null &&
      !isAllowedThumbnailUrl(raw.source.thumbnail_url)
    ) {
      raw.source = { ...raw.source, thumbnail_url: null };
    }
    if (
      raw.source &&
      typeof raw.source === 'object' &&
      raw.source.embed_url !== undefined &&
      raw.source.embed_url !== null &&
      !isAllowedEmbedUrl(raw.source.embed_url)
    ) {
      throw new UnprocessableEntityException({
        code: 'invalid_idea',
        field: 'source.embed_url',
        index: i,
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
