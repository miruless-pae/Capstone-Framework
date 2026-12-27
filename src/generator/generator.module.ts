import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CanvaModule } from '../canva/canva.module.js';
import { GeminiModule } from '../gemini/gemini.module.js';
import { MediaModule } from '../media/media.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { CanvaDesignAdapterService } from './canva-design-adapter.service.js';
import { DesignJob } from './entities/design-job.entity.js';
import { GeneratorController } from './generator.controller.js';
import { GeneratorService } from './generator.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([DesignJob]),
    GeminiModule,
    CanvaModule,
    MediaModule,
    StorageModule,
  ],
  controllers: [GeneratorController],
  providers: [GeneratorService, CanvaDesignAdapterService],
  exports: [GeneratorService],
})
export class GeneratorModule {}
