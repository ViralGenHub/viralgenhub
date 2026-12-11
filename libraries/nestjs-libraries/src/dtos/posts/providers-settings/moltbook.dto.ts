import { IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

export class MoltbookDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  submolt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsUrl()
  url?: string;
}
