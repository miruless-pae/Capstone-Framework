import { Module } from '@nestjs/common';
import { GeminiModule } from '../gemini/gemini.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { AiProvider } from './ai-provider.js';
import { CloudflareImageService } from './cloudflare-image.service.js';
import { NineRouterAiProvider } from './nine-router-ai.provider.js';

// Satu tempat untuk menukar provider AI. Dipakai oleh ai-jobs, captions, comments, dan insights.
@Module({
  imports: [GeminiModule, StorageModule],
  providers: [CloudflareImageService, { provide: AiProvider, useClass: NineRouterAiProvider }],
  exports: [AiProvider],
})
export class AiProviderModule {}
