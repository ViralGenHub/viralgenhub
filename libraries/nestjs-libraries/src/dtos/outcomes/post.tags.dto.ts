import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

export class PostTagsDto {
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  tagIds: string[];
}
