import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BrandsModule } from '../brands/brands.module.js';
import { S3StorageProvider } from './s3-storage.provider.js';
import { StorageController } from './storage.controller.js';
import { StorageProvider } from './storage-provider.js';
import { StorageService } from './storage.service.js';

// Factory memilih implementasi berdasarkan STORAGE_DRIVER. Saat ini hanya "s3"
// yang tersedia; driver baru (cloudinary, gcs) ditambah dengan menambah case.
function storageProviderFactory(config: ConfigService): StorageProvider {
  const driver = config.get<string>('STORAGE_DRIVER') ?? 's3';
  switch (driver) {
    case 's3':
      return new S3StorageProvider(config);
    default:
      throw new Error(`STORAGE_DRIVER "${driver}" tidak dikenal`);
  }
}

@Module({
  imports: [BrandsModule],
  controllers: [StorageController],
  providers: [
    {
      provide: StorageProvider,
      inject: [ConfigService],
      useFactory: storageProviderFactory,
    },
    StorageService,
  ],
  exports: [StorageService],
})
export class StorageModule {}
