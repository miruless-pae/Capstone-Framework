import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiProviderModule } from '../ai/ai-provider.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { CommentLabel } from '../comments/entities/comment-label.entity.js';
import { Comment } from '../comments/entities/comment.entity.js';
import { OauthTokensModule } from '../oauth-tokens/oauth-tokens.module.js';
import { PlatformDataModule } from '../platform-data/platform-data.module.js';
import { PublishedPost } from '../published-posts/entities/published-post.entity.js';
import { AnalyticsSnapshot } from './entities/analytics-snapshot.entity.js';
import { InsightsController } from './insights.controller.js';
import { InsightsService } from './insights.service.js';
import { InsightsSyncService } from './insights-sync.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([AnalyticsSnapshot, PublishedPost, Comment, CommentLabel]),
    BrandsModule,
    OauthTokensModule,
    PlatformDataModule,
    AiProviderModule,
  ],
  controllers: [InsightsController],
  providers: [InsightsService, InsightsSyncService],
})
export class InsightsModule {}
