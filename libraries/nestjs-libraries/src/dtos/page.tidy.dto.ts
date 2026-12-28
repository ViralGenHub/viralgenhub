import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, Matches, MaxLength } from 'class-validator';

export class TidyBatchDto {
  @IsString()
  @MaxLength(100)
  integrationId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @Matches(/^\d+(_\d+)?$/, { each: true })
  postIds: string[];
}
