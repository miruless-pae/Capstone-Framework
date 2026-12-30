import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NotificationsService } from './notifications.service.js';
import type { FcmPushService } from './fcm-push.service.js';

describe('NotificationsService (FCM Push)', () => {
  const notificationRepo = {
    create: vi.fn((data: Record<string, unknown>) => ({ id: 'notif-1', ...data })),
    save: vi.fn(async (entity: Record<string, unknown>) => entity),
    findAndCount: vi.fn(),
    countBy: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    softDelete: vi.fn(),
  };

  const deviceTokenRepo = {
    find: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn((data: Record<string, unknown>) => ({ id: 'dev-1', ...data })),
    save: vi.fn(async (entity: Record<string, unknown>) => entity),
    update: vi.fn(),
    delete: vi.fn(),
  };

  const fcmPushService = {
    sendToTokens: vi.fn(),
  } as unknown as FcmPushService & { sendToTokens: ReturnType<typeof vi.fn> };

  let service: NotificationsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new NotificationsService(
      notificationRepo as never,
      deviceTokenRepo as never,
      fcmPushService,
    );
  });

  it('saves notification, sends FCM push for publishing alerts, and deletes invalid tokens', async () => {
    deviceTokenRepo.find.mockResolvedValue([
      { token: 'valid-token' },
      { token: 'stale-token' },
    ]);
    fcmPushService.sendToTokens.mockResolvedValue({
      sent: 1,
      invalidTokens: ['stale-token'],
    });

    await service.notify(
      'user-1',
      'Posting berhasil tayang',
      '"Promo" sudah tayang di instagram.',
    );

    expect(notificationRepo.save).toHaveBeenCalledOnce();
    expect(deviceTokenRepo.find).toHaveBeenCalledWith({
      where: { userId: 'user-1', publishingAlertsEnabled: true },
      select: { token: true },
    });
    expect(fcmPushService.sendToTokens).toHaveBeenCalledWith(
      ['valid-token', 'stale-token'],
      expect.objectContaining({
        title: 'Posting berhasil tayang',
        body: '"Promo" sudah tayang di instagram.',
        channelId: 'vibr_publishing_alerts',
        data: expect.objectContaining({
          notificationId: 'notif-1',
          category: 'publishing',
        }),
      }),
    );
    expect(deviceTokenRepo.delete).toHaveBeenCalledOnce();
  });

  it('registers a new device token with preferences', async () => {
    deviceTokenRepo.findOne.mockResolvedValue(null);

    const res = await service.registerDeviceToken('user-1', {
      token: 'fcm-token-abc',
      platform: 'android',
      publishingAlertsEnabled: true,
      commentAlertsEnabled: false,
    });

    expect(deviceTokenRepo.save).toHaveBeenCalledOnce();
    expect(res).toEqual({
      id: 'dev-1',
      platform: 'android',
      publishingAlertsEnabled: true,
      commentAlertsEnabled: false,
    });
  });

  it('reassigns existing device token to the newly logged-in user', async () => {
    const existing = {
      id: 'dev-existing',
      userId: 'old-user',
      token: 'fcm-token-shared',
      platform: 'android',
      publishingAlertsEnabled: false,
      commentAlertsEnabled: false,
      deletedAt: new Date(),
    };
    deviceTokenRepo.findOne.mockResolvedValue(existing);

    const res = await service.registerDeviceToken('new-user', {
      token: 'fcm-token-shared',
      publishingAlertsEnabled: true,
    });

    expect(existing.userId).toBe('new-user');
    expect(existing.deletedAt).toBeNull();
    expect(res.publishingAlertsEnabled).toBe(true);
  });

  it('updates publishing preference for user device token', async () => {
    deviceTokenRepo.update.mockResolvedValue({ affected: 1 });

    const res = await service.updatePreferences('user-1', {
      token: 'fcm-token-abc',
      publishingAlertsEnabled: false,
    });

    expect(deviceTokenRepo.update).toHaveBeenCalledWith(
      { userId: 'user-1', token: 'fcm-token-abc' },
      { publishingAlertsEnabled: false },
    );
    expect(res).toEqual({ updated: 1 });
  });

  it('removes device token on sign out', async () => {
    deviceTokenRepo.delete.mockResolvedValue({ affected: 1 });

    const res = await service.removeDeviceToken('user-1', 'fcm-token-abc');

    expect(deviceTokenRepo.delete).toHaveBeenCalledWith({
      userId: 'user-1',
      token: 'fcm-token-abc',
    });
    expect(res).toEqual({ removed: true });
  });
});
