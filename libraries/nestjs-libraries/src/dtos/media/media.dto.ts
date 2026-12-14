import {
  IsDefined,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  ValidateIf,
  Validate,
} from 'class-validator';
import { ValidUrlExtension, ValidUrlPath } from '@gitroom/helpers/utils/valid.url.path';

export class MediaDto {
  @IsString()
  @IsDefined()
  id: string;

  @IsString()
  @IsDefined()
  @Validate(ValidUrlPath)
  @Validate(ValidUrlExtension)
  path: string;

  @ValidateIf((o) => o.alt)
  @IsString()
  alt?: string;

  @ValidateIf((o) => o.thumbnail)
  @IsUrl()
  thumbnail?: string;

  // chosen in the composer's media settings; Instagram and TikTok read it
  // when they publish a video (thumb_offset)
  @IsOptional()
  @IsNumber()
  thumbnailTimestamp?: number;

  // Set by the media retention worker when the file was removed (30 days after
  // its last published use, or by the user): `path` then holds the small
  // thumbnail. Kept here so saving an old post does not strip the flag.
  @IsOptional()
  @IsIn(['expired', 'removed'])
  expired?: 'expired' | 'removed';

  @IsOptional()
  @IsString()
  expiredPath?: string;
}
