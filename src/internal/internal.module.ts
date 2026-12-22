import { Module } from '@nestjs/common';
import { CronController } from './cron.controller.js';
import { PostSchedulesModule } from '../post-schedules/post-schedules.module.js';
import { SocialAccountsModule } from '../social-accounts/social-accounts.module.js';

// Module internal untuk endpoint yang di-trigger infra (bukan user), misalnya
// Vercel Cron Jobs → POST /internal/cron/tick-*.
@Module({
  imports: [PostSchedulesModule, SocialAccountsModule],
  controllers: [CronController],
})
export class InternalModule {}
