import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './entities/notification.entity.js';
import { NotificationDeviceToken } from './entities/device-token.entity.js';
import { FcmPushService } from './fcm-push.service.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Notification, NotificationDeviceToken])],
  controllers: [NotificationsController],
  providers: [NotificationsService, FcmPushService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
