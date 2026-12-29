import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User } from './entities/user.entity.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { Brand } from '../brands/entities/brand.entity.js';
import { CanvaAccount } from '../canva-accounts/entities/canva-account.entity.js';
import { CanvaConnection } from '../canva/entities/canva-connection.entity.js';
import { ChatService } from '../chat/chat.service.js';
import { MediaAsset } from '../media/entities/media-asset.entity.js';
import { OAuthState } from '../oauth-tokens/entities/oauth-state.entity.js';
import { OauthToken } from '../oauth-tokens/entities/oauth-token.entity.js';
import { SocialAccount } from '../social-accounts/entities/social-account.entity.js';
import { StorageService } from '../storage/storage.service.js';
import { ActivityLogsService } from '../activity-logs/activity-logs.service.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly activityLogs: ActivityLogsService,
    private readonly chat: ChatService,
    private readonly storage: StorageService,
  ) {}

  async findById(id: string): Promise<User> {
    const user = await this.userRepository.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException('User tidak ditemukan');
    }
    return user;
  }

  async updateProfile(id: string, dto: UpdateProfileDto): Promise<User> {
    await this.findById(id);
    await this.userRepository.update(id, dto);
    await this.activityLogs.log({
      userId: id,
      action: 'update',
      entity: 'users',
      entityId: id,
      metadata: { fields: Object.keys(dto) },
    });
    return await this.findById(id);
  }

  // Hapus permanen akun beserta datanya (syarat Google Play). Brand, jadwal, media,
  // caption, komentar, notifikasi, dan job desain ikut terhapus lewat ON DELETE CASCADE;
  // tabel tanpa foreign key ke users dihapus manual di sini.
  async remove(id: string): Promise<{ message: string }> {
    await this.findById(id);
    // Riwayat chat ada di layanan lain. Didahulukan: kalau gagal, belum ada yang terhapus
    // di sini dan user bisa mencoba lagi.
    await this.chat.deleteAllConversations(id);

    const files = await this.userRepository.manager.transaction(async (manager) => {
      const brands = await manager.find(Brand, { where: { userId: id }, withDeleted: true });
      const brandIds = brands.map((brand) => brand.id);
      const media = await manager.find(MediaAsset, {
        where: { brandId: In(brandIds) },
        withDeleted: true,
      });
      const socialAccounts = await manager.find(SocialAccount, {
        where: { brandId: In(brandIds) },
        withDeleted: true,
      });
      const canvaAccounts = await manager.find(CanvaAccount, {
        where: { userId: id },
        withDeleted: true,
      });

      await manager.delete(OauthToken, {
        ownerId: In([...socialAccounts, ...canvaAccounts].map((account) => account.id)),
      });
      await manager.delete(CanvaConnection, { userId: id });
      await manager.delete(OAuthState, { userId: id });
      await manager.delete(User, id);
      return media.flatMap((item) => [item.storageKey, item.thumbnail]);
    });

    // Setelah commit, supaya file tidak hilang kalau transaksi batal.
    const keys = [...new Set(files.filter((key): key is string => !!key))];
    for (let i = 0; i < keys.length; i += 10) {
      await Promise.allSettled(keys.slice(i, i + 10).map((key) => this.storage.delete(key)));
    }
    await this.activityLogs.log({ userId: null, action: 'delete', entity: 'users', entityId: id });
    return { message: 'Akun dihapus' };
  }
}
