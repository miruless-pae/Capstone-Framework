import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostSchedule } from './entities/post-schedule.entity.js';
import { PostScheduleMedia } from './entities/post-schedule-media.entity.js';
import { SocialAccount } from '../social-accounts/entities/social-account.entity.js';
import { MediaAsset } from '../media/entities/media-asset.entity.js';
import { PublishedPost } from '../published-posts/entities/published-post.entity.js';
import { BrandsModule } from '../brands/brands.module.js';
import { CaptionsModule } from '../captions/captions.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module.js';
import { OauthTokensModule } from '../oauth-tokens/oauth-tokens.module.js';
import { PostSchedulesController } from './post-schedules.controller.js';
import { PostSchedulesService } from './post-schedules.service.js';
import { PostSchedulesSchedulerService } from './post-schedules-scheduler.service.js';
import { PlatformPublisher } from './publishers/platform-publisher.js';
import { MockPlatformPublisher } from './publishers/mock-platform.publisher.js';
import { FacebookPublisher } from './publishers/facebook.publisher.js';
import { InstagramPublisher } from './publishers/instagram.publisher.js';
import { ThreadsPublisher } from './publishers/threads.publisher.js';
import { DispatchingPlatformPublisher } from './publishers/dispatching-platform.publisher.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([PostSchedule, PostScheduleMedia, SocialAccount, MediaAsset, PublishedPost]),
    BrandsModule,
    CaptionsModule,
    NotificationsModule,
    ActivityLogsModule,
    OauthTokensModule,
  ],
  controllers: [PostSchedulesController],
  providers: [
    PostSchedulesService,
    PostSchedulesSchedulerService,
    FacebookPublisher,
    InstagramPublisher,
    ThreadsPublisher,
    MockPlatformPublisher,
    DispatchingPlatformPublisher,
    // Pakai mock untuk dev tanpa Meta app, atau real publisher via dispatcher.
    // Switch dengan env USE_MOCK_PUBLISHER.
    {
      provide: PlatformPublisher,
      inject: [ConfigService, DispatchingPlatformPublisher, MockPlatformPublisher],
      useFactory: (
        config: ConfigService,
        real: DispatchingPlatformPublisher,
        mock: MockPlatformPublisher,
      ): PlatformPublisher => {
        return config.get<boolean>('USE_MOCK_PUBLISHER') ? mock : real;
      },
    },
  ],
  exports: [PostSchedulesService, PostSchedulesSchedulerService],
})
export class PostSchedulesModule {}
