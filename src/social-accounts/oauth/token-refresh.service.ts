import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThan, Repository } from 'typeorm';
import { OauthToken } from '../../oauth-tokens/entities/oauth-token.entity.js';
import { OauthTokensService } from '../../oauth-tokens/oauth-tokens.service.js';
import {
  OAuthProvider,
  Platform,
  SocialAccountStatus,
} from '../../common/enums.js';
import { SocialAccount } from '../entities/social-account.entity.js';
import { SocialOAuthProviderRegistry } from './provider-registry.js';
import type { SocialOAuthProvider } from './types.js';

export interface RefreshSummary {
  checked: number;
  refreshed: number;
  healthy: number;
  markedExpired: number;
  errors: number;
}

// Rentang default: refresh token yang akan expire dalam 7 hari ke depan.
const REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class TokenRefreshService {
  private readonly logger = new Logger(TokenRefreshService.name);

  constructor(
    @InjectRepository(OauthToken)
    private readonly tokenRepository: Repository<OauthToken>,
    @InjectRepository(SocialAccount)
    private readonly accountRepository: Repository<SocialAccount>,
    private readonly dataSource: DataSource,
    private readonly oauthTokens: OauthTokensService,
    private readonly registry: SocialOAuthProviderRegistry,
  ) {}

  // Satu putaran. Idempotent: aman dipanggil berulang.
  async runOnce(): Promise<RefreshSummary> {
    const summary: RefreshSummary = {
      checked: 0,
      refreshed: 0,
      healthy: 0,
      markedExpired: 0,
      errors: 0,
    };

    // Ambil token sosial saja (bukan canva), yang akan expire dalam
    // REFRESH_WINDOW_MS, atau tanpa expiry (perlu di-health-check saja).
    const threshold = new Date(Date.now() + REFRESH_WINDOW_MS);
    const candidates = await this.tokenRepository
      .createQueryBuilder('token')
      .addSelect(['token.accessToken', 'token.refreshToken'])
      .where('token.provider != :canva', { canva: OAuthProvider.CANVA })
      .andWhere(
        '(token.expiredAt IS NULL OR token.expiredAt <= :threshold)',
        { threshold },
      )
      .getMany();

    for (const token of candidates) {
      summary.checked++;
      try {
        await this.processToken(token, summary);
      } catch (error) {
        summary.errors++;
        this.logger.warn(
          `Gagal proses token ${token.id}: ${(error as Error).message}`,
        );
      }
    }

    this.logger.log(
      `Refresh selesai: checked=${summary.checked} refreshed=${summary.refreshed} healthy=${summary.healthy} expired=${summary.markedExpired} errors=${summary.errors}`,
    );
    return summary;
  }

  private async processToken(
    token: OauthToken,
    summary: RefreshSummary,
  ): Promise<void> {
    const account = await this.accountRepository.findOne({
      where: { id: token.ownerId },
    });
    if (!account) return;

    const provider = this.providerForPlatform(account.platform);
    if (!provider) {
      this.logger.debug(
        `Platform ${account.platform} tidak punya provider aktif — dilewati`,
      );
      return;
    }

    // Ambil versi terdekripsi.
    const decrypted = await this.oauthTokens.getDecrypted(
      token.provider,
      token.ownerId,
    );
    if (!decrypted) return;

    // 1. Coba refresh dulu kalau provider mendukung.
    if (provider.refresh) {
      try {
        const refreshed = await provider.refresh(decrypted.accessToken);
        if (refreshed) {
          await this.oauthTokens.upsert(
            token.provider,
            token.ownerId,
            {
              accessToken: refreshed.accessToken,
              refreshToken: refreshed.refreshToken,
              expiredAt: refreshed.expiresAt,
            },
          );
          await this.markStatus(account.id, SocialAccountStatus.CONNECTED);
          summary.refreshed++;
          return;
        }
      } catch (error) {
        this.logger.warn(
          `Refresh untuk ${account.platform}/${account.id} gagal: ${(error as Error).message}`,
        );
        // fall through ke healthCheck
      }
    }

    // 2. Health check fallback.
    if (provider.healthCheck) {
      const health = await provider.healthCheck(decrypted.accessToken);
      if (health.healthy) {
        await this.markStatus(account.id, SocialAccountStatus.CONNECTED);
        summary.healthy++;
      } else {
        await this.markStatus(account.id, SocialAccountStatus.EXPIRED);
        summary.markedExpired++;
        this.logger.log(
          `Token ${account.platform}/${account.id} ditandai expired: ${health.reason}`,
        );
      }
      return;
    }

    // Tidak bisa refresh maupun cek — biarkan saja.
  }

  private providerForPlatform(platform: Platform): SocialOAuthProvider | null {
    return this.registry.get(platform);
  }

  private async markStatus(
    accountId: string,
    status: SocialAccountStatus,
  ): Promise<void> {
    await this.accountRepository.update(accountId, { status });
  }
}
