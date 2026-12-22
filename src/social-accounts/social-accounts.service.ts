import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { SocialAccount } from './entities/social-account.entity.js';
import { providerOf } from '../common/enums.js';
import { BrandsService } from '../brands/brands.service.js';
import { OauthTokensService } from '../oauth-tokens/oauth-tokens.service.js';
import { ActivityLogsService } from '../activity-logs/activity-logs.service.js';

@Injectable()
export class SocialAccountsService {
  constructor(
    @InjectRepository(SocialAccount)
    private readonly accountRepository: Repository<SocialAccount>,
    private readonly dataSource: DataSource,
    private readonly brandsService: BrandsService,
    private readonly oauthTokens: OauthTokensService,
    private readonly activityLogs: ActivityLogsService,
  ) {}

  async findAll(brandId: string, userId: string): Promise<SocialAccount[]> {
    await this.brandsService.findOwned(brandId, userId);
    return await this.accountRepository.find({
      where: { brandId },
      order: { platform: 'ASC', accountName: 'ASC' },
    });
  }

  // Method connect() trust-the-client dihapus. Alur connect sekarang via
  // SocialOAuthService.handleCallback (lihat oauth/social-oauth.service.ts).

  async disconnect(id: string, userId: string): Promise<{ message: string }> {
    const account = await this.accountRepository.findOne({
      where: { id, brand: { userId } },
    });
    if (!account) {
      throw new NotFoundException('Akun sosial tidak ditemukan');
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(SocialAccount).update(id, { updatedBy: userId });
      await manager.getRepository(SocialAccount).softDelete(id);
      await this.oauthTokens.remove(providerOf(account.platform), id, manager);
    });
    await this.activityLogs.log({
      userId,
      action: 'disconnect',
      entity: 'social_accounts',
      entityId: id,
      metadata: { platform: account.platform },
    });
    return { message: `Akun ${account.platform} diputuskan` };
  }
}
