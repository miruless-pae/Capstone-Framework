import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ListNotificationsQueryDto {
  // implicit conversion mengubah string "false" menjadi true, jadi dibaca manual
  @IsOptional()
  @Transform(({ obj }) => obj.unreadOnly === true || obj.unreadOnly === 'true')
  @IsBoolean()
  unreadOnly?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class RegisterDeviceTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  token!: string;

  @IsOptional()
  @IsIn(['android', 'ios', 'web'])
  platform?: 'android' | 'ios' | 'web';

  @IsOptional()
  @IsBoolean()
  publishingAlertsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  commentAlertsEnabled?: boolean;
}

export class RemoveDeviceTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  token!: string;
}

export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  token?: string;

  @IsOptional()
  @IsBoolean()
  publishingAlertsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  commentAlertsEnabled?: boolean;
}
