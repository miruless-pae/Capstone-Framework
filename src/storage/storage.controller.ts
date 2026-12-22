import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { BrandsService } from '../brands/brands.service.js';
import { StorageService } from './storage.service.js';

const MAX_BYTES = 2 * 1024 * 1024 * 1024;

export class CreateUploadIntentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  filename: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  mimeType: string;

  @IsInt()
  @Min(1)
  @Max(MAX_BYTES)
  size: number;

  @IsOptional()
  @IsIn(['media', 'thumbnail'])
  purpose?: 'media' | 'thumbnail';
}

// Endpoint yang bridging antara frontend (upload langsung ke storage) dan
// MediaService (daftar metadata setelah upload selesai).
//
// Flow client:
//   1. POST /brands/:brandId/storage/upload-intent  → { uploadUrl, storageKey, ... }
//   2. PUT uploadUrl (dengan headers.Content-Type, body = file)
//   3. POST /brands/:brandId/media { storageKey, filename, mimeType, size, ... }
@Controller('brands/:brandId/storage')
export class StorageController {
  constructor(
    private readonly storage: StorageService,
    private readonly brandsService: BrandsService,
  ) {}

  @Post('upload-intent')
  async createUploadIntent(
    @CurrentUser() user: AuthUser,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: CreateUploadIntentDto,
  ) {
    await this.brandsService.findOwned(brandId, user.id);
    return this.storage.createUploadIntent({
      brandId,
      filename: dto.filename,
      mimeType: dto.mimeType,
      size: dto.size,
      purpose: dto.purpose,
    });
  }
}
