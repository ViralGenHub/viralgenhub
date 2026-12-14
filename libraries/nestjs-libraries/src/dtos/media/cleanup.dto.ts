import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
} from 'class-validator';
import { BadRequestException } from '@nestjs/common';

export const CLEANUP_PRESETS = [
  'published_older_7d',
  'all_published',
  'unused',
] as const;

// Body of POST /media/cleanup and /media/cleanup/preview: either a preset or
// the ids the user ticked in the library
export class CleanupDto {
  @IsOptional()
  @IsIn(CLEANUP_PRESETS as unknown as string[])
  preset?: (typeof CLEANUP_PRESETS)[number];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids?: string[];

  @IsOptional()
  @IsBoolean()
  confirm?: boolean;
}

export const cleanupSelector = (dto: CleanupDto) => {
  if (dto.ids && dto.ids.length && !dto.preset) {
    return { ids: dto.ids };
  }
  if (dto.preset && !(dto.ids && dto.ids.length)) {
    return { preset: dto.preset };
  }
  throw new BadRequestException(
    'Choose either a clean-up preset or the files to delete.'
  );
};
