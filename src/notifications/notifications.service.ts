import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Notification } from './entities/notification.entity.js';
import { NotificationDeviceToken } from './entities/device-token.entity.js';
import {
  ListNotificationsQueryDto,
  RegisterDeviceTokenDto,
  UpdateNotificationPreferencesDto,
} from './dto/notification.dto.js';
import { FcmPushService } from './fcm-push.service.js';

export type NotificationCategory = 'publishing' | 'comment' | 'general';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(NotificationDeviceToken)
    private readonly deviceTokenRepository: Repository<NotificationDeviceToken>,
    private readonly fcmPushService: FcmPushService,
  ) {}

  // Dipanggil modul lain (mis. hasil publish). Gagal membuat notifikasi tidak boleh menggagalkan aksi utama.
  async notify(
    userId: string,
    title: string,
    message: string,
    options?: { category?: NotificationCategory; data?: Record<string, string> },
  ): Promise<void> {
    let notificationId: string | undefined;
    try {
      const saved = await this.notificationRepository.save(
        this.notificationRepository.create({ userId, title, message }),
      );
      notificationId = saved.id;
    } catch (error) {
      this.logger.error('Gagal membuat notifikasi', error as Error);
      return;
    }

    // Kirim push FCM agar notifikasi tetap masuk walaupun aplikasi ditutup.
    try {
      const category = options?.category ?? this.inferCategory(title, message);
      const tokens = await this.findEligiblePushTokens(userId, category);
      if (tokens.length === 0) return;

      const result = await this.fcmPushService.sendToTokens(tokens, {
        title,
        body: message,
        channelId: 'vibr_publishing_alerts',
        data: {
          ...options?.data,
          ...(notificationId ? { notificationId } : {}),
          category,
        },
      });

      if (result.invalidTokens.length > 0) {
        await this.deviceTokenRepository.delete({ token: In(result.invalidTokens) });
      }
    } catch (error) {
      this.logger.warn(
        `Gagal mengirim push FCM: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async registerDeviceToken(userId: string, dto: RegisterDeviceTokenDto) {
    const token = dto.token.trim();
    const existing = await this.deviceTokenRepository.findOne({
      where: { token },
      withDeleted: true,
    });

    if (existing) {
      existing.userId = userId;
      existing.platform = dto.platform ?? existing.platform ?? 'android';
      if (dto.publishingAlertsEnabled !== undefined) {
        existing.publishingAlertsEnabled = dto.publishingAlertsEnabled;
      }
      if (dto.commentAlertsEnabled !== undefined) {
        existing.commentAlertsEnabled = dto.commentAlertsEnabled;
      }
      existing.deletedAt = null;
      const saved = await this.deviceTokenRepository.save(existing);
      return {
        id: saved.id,
        platform: saved.platform,
        publishingAlertsEnabled: saved.publishingAlertsEnabled,
        commentAlertsEnabled: saved.commentAlertsEnabled,
      };
    }

    const created = await this.deviceTokenRepository.save(
      this.deviceTokenRepository.create({
        userId,
        token,
        platform: dto.platform ?? 'android',
        publishingAlertsEnabled: dto.publishingAlertsEnabled ?? true,
        commentAlertsEnabled: dto.commentAlertsEnabled ?? false,
      }),
    );

    return {
      id: created.id,
      platform: created.platform,
      publishingAlertsEnabled: created.publishingAlertsEnabled,
      commentAlertsEnabled: created.commentAlertsEnabled,
    };
  }

  async removeDeviceToken(userId: string, token: string): Promise<{ removed: boolean }> {
    const result = await this.deviceTokenRepository.delete({
      userId,
      token: token.trim(),
    });
    return { removed: (result.affected ?? 0) > 0 };
  }

  async updatePreferences(
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<{ updated: number }> {
    const patch: {
      publishingAlertsEnabled?: boolean;
      commentAlertsEnabled?: boolean;
    } = {};
    if (dto.publishingAlertsEnabled !== undefined) {
      patch.publishingAlertsEnabled = dto.publishingAlertsEnabled;
    }
    if (dto.commentAlertsEnabled !== undefined) {
      patch.commentAlertsEnabled = dto.commentAlertsEnabled;
    }
    if (Object.keys(patch).length === 0) {
      return { updated: 0 };
    }

    const where = dto.token?.trim()
      ? { userId, token: dto.token.trim() }
      : { userId };

    const result = await this.deviceTokenRepository.update(where, patch);
    return { updated: result.affected ?? 0 };
  }

  async findMine(userId: string, query: ListNotificationsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.notificationRepository.findAndCount({
      where: { userId, ...(query.unreadOnly ? { readAt: IsNull() } : {}) },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const unread = await this.notificationRepository.countBy({ userId, readAt: IsNull() });
    return { items, total, unread, page, limit };
  }

  async markRead(id: string, userId: string): Promise<Notification> {
    const notification = await this.notificationRepository.findOne({ where: { id, userId } });
    if (!notification) {
      throw new NotFoundException('Notifikasi tidak ditemukan');
    }
    if (!notification.readAt) {
      notification.readAt = new Date();
      await this.notificationRepository.update(id, { readAt: notification.readAt });
    }
    return notification;
  }

  async markAllRead(userId: string): Promise<{ updated: number }> {
    const result = await this.notificationRepository.update(
      { userId, readAt: IsNull() },
      { readAt: new Date() },
    );
    return { updated: result.affected ?? 0 };
  }

  async remove(id: string, userId: string): Promise<{ message: string }> {
    const notification = await this.notificationRepository.findOne({ where: { id, userId } });
    if (!notification) {
      throw new NotFoundException('Notifikasi tidak ditemukan');
    }
    await this.notificationRepository.softDelete(id);
    return { message: 'Notifikasi dihapus' };
  }

  private inferCategory(title: string, message: string): NotificationCategory {
    const text = `${title} ${message}`.toLowerCase();
    if (
      text.includes('posting') ||
      text.includes('publikasi') ||
      text.includes('tayang') ||
      text.includes('publish') ||
      text.includes('jadwal')
    ) {
      return 'publishing';
    }
    if (text.includes('komentar') || text.includes('comment')) {
      return 'comment';
    }
    return 'general';
  }

  private async findEligiblePushTokens(
    userId: string,
    category: NotificationCategory,
  ): Promise<string[]> {
    const where: Record<string, unknown> = { userId };
    if (category === 'publishing') {
      where.publishingAlertsEnabled = true;
    } else if (category === 'comment') {
      where.commentAlertsEnabled = true;
    }

    const devices = await this.deviceTokenRepository.find({
      where,
      select: { token: true },
    });
    return devices.map((device) => device.token);
  }
}
