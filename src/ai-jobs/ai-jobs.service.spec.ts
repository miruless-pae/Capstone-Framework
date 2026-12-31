import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { AiJobStatus, AiJobType } from '../common/enums.js';
import { AiJobsService } from './ai-jobs.service.js';
import { GenerateImageDto } from './dto/ai-job.dto.js';

const ID_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const ID_B = '3f2504e0-4f89-41d3-9a0c-0305e82c3302';

function setup(seed: any[] = []) {
  const jobs: any[] = [...seed];
  const jobRepository = {
    create: (value: any) => value,
    save: vi.fn(async (value: any) => {
      const job = { id: `job-${jobs.length + 1}`, brand: { toneOfVoice: null }, ...value };
      jobs.push(job);
      return job;
    }),
    findOne: async ({ where }: any) => jobs.find((job) => job.id === where.id) ?? null,
    findOneOrFail: async ({ where }: any) => jobs.find((job) => job.id === where.id),
    update: async (id: string, patch: any) => Object.assign(jobs.find((job) => job.id === id), patch),
  };
  const mediaRepository = {
    existsBy: async ({ id }: any) => [ID_A, ID_B].includes(id),
    // Database tidak menjamin urutan
    findBy: async ({ id }: any) =>
      [
        { id: ID_B, storageKey: 'b.png' },
        { id: ID_A, storageKey: 'a.png' },
      ].filter((asset) => id.value.includes(asset.id)),
    create: (value: any) => value,
    save: async (value: any) => ({ id: 'hasil', ...value }),
  };
  const provider = { generateImage: vi.fn(async (_request: any) => ({ storageKey: 'k' })) };
  const service = new AiJobsService(
    jobRepository as any,
    mediaRepository as any,
    { findOwned: async () => ({}) } as any,
    provider as any,
  );
  return { service, provider, jobs };
}

describe('AiJobsService gambar referensi', () => {
  const keys = (provider: any) => provider.generateImage.mock.calls[0][0].referenceStorageKeys;

  it('meneruskan semua referensi sesuai urutan pilihan pengguna', async () => {
    const { service, provider, jobs } = setup();
    await service.generateImage('b1', 'u1', { prompt: 'x', referenceAssetIds: [ID_A, ID_B] });
    await vi.waitFor(() => expect(jobs[0].status).toBe(AiJobStatus.COMPLETED));
    expect(keys(provider)).toEqual(['a.png', 'b.png']);
  });

  it('menerima bentuk lama dan tanpa referensi', async () => {
    const old = setup();
    await old.service.generateImage('b1', 'u1', { prompt: 'x', referenceAssetId: ID_B });
    await vi.waitFor(() => expect(old.jobs[0].status).toBe(AiJobStatus.COMPLETED));
    expect(keys(old.provider)).toEqual(['b.png']);

    const none = setup();
    await none.service.generateImage('b1', 'u1', { prompt: 'x' });
    await vi.waitFor(() => expect(none.jobs[0].status).toBe(AiJobStatus.COMPLETED));
    expect(keys(none.provider)).toEqual([]);
  });

  it('generate ulang job lama tetap membawa referensinya', async () => {
    const { service, provider, jobs } = setup([
      {
        id: 'lama',
        brandId: 'b1',
        jobType: AiJobType.GENERATE_IMAGE,
        inputJson: { prompt: 'x', style: null, aspectRatio: '1:1', referenceAssetId: ID_A },
      },
    ]);
    await service.regenerate('lama', 'u1');
    await vi.waitFor(() => expect(jobs[1].status).toBe(AiJobStatus.COMPLETED));
    expect(keys(provider)).toEqual(['a.png']);
  });

  it('menolak referensi yang bukan milik brand', async () => {
    const { service } = setup();
    await expect(
      service.generateImage('b1', 'u1', { prompt: 'x', referenceAssetIds: ['lain'] }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('DTO: paling banyak 4 referensi dan semuanya UUID', async () => {
    const errors = (referenceAssetIds: unknown) =>
      validate(plainToInstance(GenerateImageDto, { prompt: 'x', referenceAssetIds }));
    expect(await errors([ID_A, ID_B])).toHaveLength(0);
    expect(await errors(Array(5).fill(ID_A))).toHaveLength(1);
    expect(await errors(['bukan-uuid'])).toHaveLength(1);
  });
});
