import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CaptionFromImageDto {
  @IsUrl({ require_tld: false })
  @MaxLength(2000)
  imageUrl: string;

  @IsOptional()
  @IsString()
  @IsIn(['instagram', 'facebook', 'threads'])
  platform?: string;

  @IsOptional()
  @IsString()
  @IsIn(['Professional', 'Casual', 'Playful', 'Witty', 'Inspirational'])
  tone?: string;

  @IsOptional()
  @IsString()
  @IsIn(['id', 'en'])
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  brandContext?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  hashtagCount?: number;
}
