import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { Platform } from '../../common/enums.js';
import { PostSchedule } from '../entities/post-schedule.entity.js';
import { FacebookPublisher } from './facebook.publisher.js';
import { InstagramPublisher } from './instagram.publisher.js';
import { PlatformPublisher, PublishResult } from './platform-publisher.js';
import { ThreadsPublisher } from './threads.publisher.js';

// Publisher yang di-bind ke DI token `PlatformPublisher`. Memilih publisher
// konkret berdasarkan social_account.platform. Dengan pola ini, menambah
// platform baru = tambah publisher + tambah case di sini (dan daftarkan di
// module providers).
@Injectable()
export class DispatchingPlatformPublisher extends PlatformPublisher {
  constructor(
    private readonly facebook: FacebookPublisher,
    private readonly instagram: InstagramPublisher,
    private readonly threads: ThreadsPublisher,
  ) {
    super();
  }

  async publish(schedule: PostSchedule): Promise<PublishResult> {
    const platform = schedule.socialAccount.platform;
    switch (platform) {
      case Platform.FACEBOOK:
        return this.facebook.publish(schedule);
      case Platform.INSTAGRAM:
        return this.instagram.publish(schedule);
      case Platform.THREADS:
        return this.threads.publish(schedule);
      default:
        throw new InternalServerErrorException(
          `Publisher untuk platform ${platform} belum tersedia`,
        );
    }
  }
}
