import { IsIn, IsOptional, IsString } from 'class-validator';

export class BillingSubscribeDto {
  @IsIn(['MONTHLY', 'YEARLY'])
  period: 'MONTHLY' | 'YEARLY';

  // Only sold plans can be bought. PRO and ULTIMATE (In-house) are refused
  // with a 400 by the validation pipe.
  @IsIn(['STANDARD', 'TEAM'])
  billing: 'STANDARD' | 'TEAM';

  @IsString()
  @IsOptional()
  utm: string;

  @IsString()
  @IsOptional()
  dub: string;

  @IsString()
  @IsOptional()
  datafast_session_id: string;

  @IsString()
  @IsOptional()
  datafast_visitor_id: string;
}
