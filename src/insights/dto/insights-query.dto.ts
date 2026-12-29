import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Platform, PostType } from '../../common/enums.js';

// Layar Wawasan di aplikasi
export class PerformanceQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([7, 14, 30, 60, 90])
  days?: number;

  @IsOptional()
  @IsEnum(Platform)
  platform?: Platform;

  @IsOptional()
  @IsEnum(PostType)
  postType?: PostType;
}

export class OverviewQueryDto {
  // chip "All / Instagram / Facebook / Threads"
  @IsOptional()
  @IsEnum(Platform)
  platform?: Platform;

  // chip "7D / 30D / 90D"
  @IsOptional()
  @IsIn(['7d', '30d', '90d'])
  range?: '7d' | '30d' | '90d';

  // zona waktu untuk "best post time"; default Asia/Jakarta
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}
