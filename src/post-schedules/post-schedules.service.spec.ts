import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Platform, PostScheduleStatus, SocialAccountStatus } from '../common/enums.js';
import { PostSchedulesService } from './post-schedules.service.js';

const FUTURE = new Date(Date.now() + 86_400_000).toISOString();
const account = (id: string, platform: Platform) => ({
  id,
  platform,
  status: SocialAccountStatus.CONNECTED,
});

// threads_scheduling dimatikan: assertEnabled selalu menolak
function setup(current: Platform, status = PostScheduleStatus.DRAFT, target = current) {
  const schedule = {
    id: 's1',
    brandId: 'b1',
    status,
    socialAccountId: 'current',
    socialAccount: account('current', current),
    media: [],
  };
  const scheduleRepository = {
    findOne: vi.fn(async () => schedule),
    update: vi.fn(async () => undefined),
  };
  const transaction = vi.fn(async () => 's1');
  const assertEnabled = vi.fn(async () => {
    throw new ForbiddenException('dinonaktifkan');
  });
  const service = new PostSchedulesService(
    scheduleRepository as any,
    { findOne: vi.fn(async () => account('target', target)) } as any,
    {} as any,
    {} as any,
    { transaction } as any,
    { findOwned: vi.fn(async () => ({})) } as any,
    {} as any,
    {} as any,
    { log: vi.fn(async () => undefined) } as any,
    {} as any,
    { assertEnabled } as any,
  );
  return { service, scheduleRepository, transaction };
}
const create = (scheduledAt?: string) =>
  ({ socialAccountId: 'target', title: 't', postType: 'feed', scheduledAt }) as any;

describe('PostSchedulesService saat threads_scheduling mati', () => {
  it('menolak jadwal baru Threads sebelum ada yang tersimpan', async () => {
    const { service, transaction } = setup(Platform.THREADS);
    await expect(service.create('b1', 'u1', create(FUTURE))).rejects.toThrow('dinonaktifkan');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('draft Threads dan jadwal platform lain tetap bisa dibuat', async () => {
    await expect(setup(Platform.THREADS).service.create('b1', 'u1', create())).resolves.toBeTruthy();
    await expect(
      setup(Platform.INSTAGRAM).service.create('b1', 'u1', create(FUTURE)),
    ).resolves.toBeTruthy();
  });

  it('menolak menjadwalkan draft Threads', async () => {
    const { service, scheduleRepository } = setup(Platform.THREADS);
    await expect(service.schedule('s1', 'u1', { scheduledAt: FUTURE })).rejects.toThrow();
    expect(scheduleRepository.update).not.toHaveBeenCalled();
  });

  it('menolak memindahkan jadwal aktif ke akun Threads', async () => {
    const { service } = setup(Platform.INSTAGRAM, PostScheduleStatus.SCHEDULED, Platform.THREADS);
    await expect(service.update('s1', 'u1', { socialAccountId: 'target' })).rejects.toThrow();
  });

  it('judul jadwal Threads yang sudah ada tetap bisa diubah', async () => {
    const { service } = setup(Platform.THREADS, PostScheduleStatus.SCHEDULED);
    await expect(service.update('s1', 'u1', { title: 'baru' })).resolves.toBeTruthy();
  });
});
