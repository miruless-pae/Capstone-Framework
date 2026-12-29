import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { FeatureFlagState } from '../../common/enums.js';
import { APP_FEATURES } from './app-features.js';
import { FeatureFlagsService } from './feature-flags.service.js';

function setup(flag: Record<string, unknown> | null) {
  const inserted: any[] = [];
  const builder: any = {
    insert: () => builder,
    values: (row: unknown) => (inserted.push(row), builder),
    orIgnore: () => builder,
    execute: vi.fn(async () => undefined),
  };
  const repo = {
    findOne: vi.fn(async () => flag),
    find: vi.fn(async () => (flag ? [flag] : [])),
    existsBy: vi.fn(async ({ key }: { key: string }) => flag?.key === key),
    save: vi.fn(async (row: unknown) => row),
    softRemove: vi.fn(async () => undefined),
    createQueryBuilder: () => builder,
  };
  return { service: new FeatureFlagsService(repo as any), repo, inserted };
}
const flag = (state: FeatureFlagState, rolloutPercent = 0, key = 'threads_scheduling') => ({
  id: 'f1',
  key,
  state,
  rolloutPercent,
});

describe('FeatureFlagsService.isEnabled', () => {
  it('ON menyala dan OFF mati, apa pun nilai rolloutPercent', async () => {
    const on = setup(flag(FeatureFlagState.ON, 0)).service;
    const off = setup(flag(FeatureFlagState.OFF, 100)).service;
    expect(await on.isEnabled('threads_scheduling', 'u1')).toBe(true);
    expect(await off.isEnabled('threads_scheduling', 'u1')).toBe(false);
  });

  it('flag yang belum ada dianggap menyala', async () => {
    expect(await setup(null).service.isEnabled('ai_caption', 'u1')).toBe(true);
  });

  it('PARTIAL mengikuti persentase dan konsisten per user', async () => {
    const users = Array.from({ length: 2000 }, (_, i) => `user-${i}`);
    const run = (percent: number) => {
      const { service } = setup(flag(FeatureFlagState.PARTIAL, percent));
      return Promise.all(users.map((u) => service.isEnabled('threads_scheduling', u)));
    };
    const count = (results: boolean[]) => results.filter(Boolean).length;
    const at30 = await run(30);
    const at60 = await run(60);
    expect(count(await run(0))).toBe(0);
    expect(count(await run(100))).toBe(2000);
    expect(count(at30) / 2000).toBeCloseTo(0.3, 1);
    expect(await run(30)).toEqual(at30);
    // menaikkan persentase tidak mencabut akses user yang sudah dapat
    expect(at30.every((enabled, i) => !enabled || at60[i])).toBe(true);
  });

  it('assertEnabled menolak dengan pesan yang jelas', async () => {
    const { service } = setup(flag(FeatureFlagState.OFF));
    const error = await service.assertEnabled('threads_scheduling', 'u1').catch((e) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.message).toContain('Penjadwalan Threads');
  });
});

describe('FeatureFlagsService flag bawaan', () => {
  it('membuat flag yang belum ada dalam keadaan ON tanpa menyentuh yang sudah ada', async () => {
    const { service, inserted } = setup(flag(FeatureFlagState.OFF));
    await service.onApplicationBootstrap();
    expect(inserted.map((row) => row.key).sort()).toEqual(
      Object.keys(APP_FEATURES)
        .filter((key) => key !== 'threads_scheduling')
        .sort(),
    );
    expect(inserted.every((row) => row.state === FeatureFlagState.ON)).toBe(true);
  });

  it('gagal menyiapkan flag tidak menghentikan aplikasi', async () => {
    const { service, repo } = setup(null);
    (service as any).logger = { error: vi.fn() };
    repo.existsBy.mockRejectedValue(new Error('db mati'));
    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it('tidak bisa dihapus atau diganti key-nya, flag lain bisa', async () => {
    const builtIn = setup(flag(FeatureFlagState.OFF));
    await expect(builtIn.service.remove('f1')).rejects.toBeInstanceOf(ConflictException);
    await expect(builtIn.service.update('f1', 'a', { key: 'lain' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(builtIn.repo.softRemove).not.toHaveBeenCalled();
    const other = setup(flag(FeatureFlagState.OFF, 0, 'ai_video_generation'));
    await expect(other.service.remove('f1')).resolves.toEqual({ ok: true });
  });

  it('findAll menandai flag yang tersambung', async () => {
    const connected = await setup(flag(FeatureFlagState.ON)).service.findAll();
    const other = await setup(flag(FeatureFlagState.ON, 0, 'canva_import_v2')).service.findAll();
    expect([connected[0].isConnected, other[0].isConnected]).toEqual([true, false]);
  });
});
