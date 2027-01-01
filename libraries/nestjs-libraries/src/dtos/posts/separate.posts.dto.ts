import { Type } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';

// the text goes to the AI model, so both values are bounded
export class SeparatePostsDto {
  @IsString()
  @MaxLength(100000)
  content: string;

  @Type(() => Number)
  @IsInt()
  @Min(20)
  @Max(100000)
  len: number;
}
