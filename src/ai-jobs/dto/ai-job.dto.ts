import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { AiJobType, AspectRatio } from '../../common/enums.js';

// Layar "Create with AI"
export class GenerateImageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  prompt: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  style?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  tone?: string;

  @IsOptional()
  @IsEnum(AspectRatio)
  aspectRatio?: AspectRatio;

  // "Attach image / reference" -> id media_assets milik brand ini
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsUUID(undefined, { each: true })
  referenceAssetIds?: string[];

  // Bentuk lama (satu referensi), masih dipakai aplikasi versi sebelumnya
  @IsOptional()
  @IsUUID()
  referenceAssetId?: string;
}

export class RemoveBackgroundDto {
  @IsUUID()
  mediaAssetId: string;
}

export class ListAiJobsQueryDto {
  @IsOptional()
  @IsEnum(AiJobType)
  jobType?: AiJobType;
}
