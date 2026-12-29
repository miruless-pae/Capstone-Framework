import { createHash } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FeatureFlag } from './entities/feature-flag.entity.js';
import { CreateFeatureFlagDto, UpdateFeatureFlagDto } from './dto/feature-flag.dto.js';
import { FeatureFlagState } from '../../common/enums.js';
import { APP_FEATURES, isAppFeature } from './app-features.js';
import type { AppFeature } from './app-features.js';

@Injectable()
export class FeatureFlagsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(FeatureFlagsService.name);

  constructor(
    @InjectRepository(FeatureFlag)
    private readonly repo: Repository<FeatureFlag>,
  ) {}

  // Fitur yang belum punya baris flag dibuatkan dalam keadaan ON, supaya langsung
  // muncul di panel admin tanpa mengubah perilaku aplikasi.
  async onApplicationBootstrap() {
    try {
      for (const [key, feature] of Object.entries(APP_FEATURES)) {
        if (await this.repo.existsBy({ key })) continue;
        await this.repo
          .createQueryBuilder()
          .insert()
          .values({ key, ...feature, state: FeatureFlagState.ON, rolloutPercent: 100 })
          .orIgnore() // instance lain bisa membuatnya bersamaan
          .execute();
      }
    } catch (error) {
      this.logger.error('Gagal menyiapkan feature flag bawaan', error as Error);
    }
  }

  // isConnected=false: flag tersimpan, tetapi tidak ada kode yang membacanya.
  async findAll() {
    const rows = await this.repo.find({ order: { key: 'ASC' } });
    return rows.map((row) => ({ ...row, isConnected: isAppFeature(row.key) }));
  }

  // Dibaca langsung dari database supaya perubahan admin berlaku saat itu juga.
  async isEnabled(feature: AppFeature, userId: string): Promise<boolean> {
    const flag = await this.repo.findOne({ where: { key: feature } });
    if (!flag) return true;
    if (flag.state === FeatureFlagState.PARTIAL) {
      return rolloutBucket(feature, userId) < flag.rolloutPercent;
    }
    return flag.state === FeatureFlagState.ON;
  }

  async assertEnabled(feature: AppFeature, userId: string): Promise<void> {
    if (!(await this.isEnabled(feature, userId))) {
      throw new ForbiddenException(
        `Fitur "${APP_FEATURES[feature].label}" sedang dinonaktifkan oleh admin`,
      );
    }
  }

  async findOne(id: string) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Flag tidak ditemukan');
    return row;
  }

  async create(adminId: string, dto: CreateFeatureFlagDto) {
    const exists = await this.repo.findOne({ where: { key: dto.key } });
    if (exists) throw new ConflictException('key sudah terdaftar');
    const row = this.repo.create({ ...dto, createdBy: adminId, updatedBy: adminId });
    return this.repo.save(row);
  }

  async update(id: string, adminId: string, dto: UpdateFeatureFlagDto) {
    const row = await this.findOne(id);
    if (isAppFeature(row.key) && dto.key !== undefined && dto.key !== row.key) {
      throw new ConflictException('Key flag bawaan aplikasi tidak dapat diubah');
    }
    Object.assign(row, dto, { updatedBy: adminId });
    return this.repo.save(row);
  }

  // Kill switch cepat: langsung OFF tanpa ubah rolloutPercent / audience.
  async kill(id: string, adminId: string) {
    const row = await this.findOne(id);
    row.state = FeatureFlagState.OFF;
    row.updatedBy = adminId;
    return this.repo.save(row);
  }

  async remove(id: string) {
    const row = await this.findOne(id);
    // tanpa baris flag fitur dianggap ON, jadi menghapus flag OFF akan menyalakan fiturnya
    if (isAppFeature(row.key)) {
      throw new ConflictException('Flag bawaan aplikasi tidak dapat dihapus, matikan saja');
    }
    await this.repo.softRemove(row);
    return { ok: true };
  }
}

// Angka tetap 0..99 per user per fitur, supaya hasil rollout parsial tidak berubah-ubah.
function rolloutBucket(feature: string, userId: string): number {
  return createHash('sha256').update(`${feature}:${userId}`).digest().readUInt32BE(0) % 100;
}
