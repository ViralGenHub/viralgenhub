import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { EXPO_PUSH_TOKEN_REGEX } from '@gitroom/helpers/utils/mobile.app';

export class UserDeviceDto {
  @IsString()
  @MaxLength(300)
  @Matches(EXPO_PUSH_TOKEN_REGEX, {
    message: 'token must be an Expo push token',
  })
  token: string;

  @IsIn(['ios', 'android'])
  platform: 'ios' | 'android';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  appVersion?: string;
}

export class RemoveUserDeviceDto {
  @IsString()
  @MaxLength(300)
  @Matches(EXPO_PUSH_TOKEN_REGEX, {
    message: 'token must be an Expo push token',
  })
  token: string;
}
