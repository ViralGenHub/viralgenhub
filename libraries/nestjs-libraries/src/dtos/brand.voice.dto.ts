import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';
import { BRAND_LIMITS } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.service';

export class BrandVoiceDto {
  @IsString()
  @MaxLength(BRAND_LIMITS.voice)
  voice: string;

  @IsArray()
  @ArrayMaxSize(BRAND_LIMITS.facts)
  @IsString({ each: true })
  @MaxLength(BRAND_LIMITS.fact, { each: true })
  facts: string[];

  @IsArray()
  @ArrayMaxSize(BRAND_LIMITS.avoid)
  @IsString({ each: true })
  @MaxLength(BRAND_LIMITS.topic, { each: true })
  avoid: string[];
}
