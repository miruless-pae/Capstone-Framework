import { Module } from '@nestjs/common';
import { PlatformDataClient } from './platform-data.client.js';

@Module({ providers: [PlatformDataClient], exports: [PlatformDataClient] })
export class PlatformDataModule {}
