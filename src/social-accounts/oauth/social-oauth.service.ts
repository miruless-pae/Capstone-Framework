import {
  BadRequestException,
  Injectable,
  Logger,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { DataSource, In, IsNull, LessThanOrEqual, MoreThan, Not, Repository } from 'typeorm';
import { OAuthState } from '../../oauth-tokens/entities/oauth-state.entity.js';
import { OauthTokensService } from '../../oauth-tokens/oauth-tokens.service.js';
import { Platform, SocialAccountStatus, providerOf } from '../../common/enums.js';
import { BrandsService } from '../../brands/brands.service.js';
import { ActivityLogsService } from '../../activity-logs/activity-logs.service.js';
import { PostSchedule } from '../../post-schedules/entities/post-schedule.entity.js';
import { SocialAccount } from '../entities/social-account.entity.js';
import { SocialOAuthProviderRegistry } from './provider-registry.js';
import { AvailableAccount, NormalizedToken, SocialOAuthProvider } from './types.js';

const STATE_TTL_MS = 5 * 60 * 1000;
const STATE_HEX_LENGTH = 64;

export interface StartConnectResult {
  url: string;
  // Dikembalikan agar FE bisa memantau progress (opsional). State sendiri di-
  // consume oleh callback dan tidak boleh dipakai ulang.
  state: string;
}

export interface FinalizeConnectResult {
  socialAccount: SocialAccount;
}

@Injectable()
export class SocialOAuthService {
  private readonly logger = new Logger(SocialOAuthService.name);
  private readonly frontendUrl: string;

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    @InjectRepository(OAuthState)
    private readonly stateRepository: Repository<OAuthState>,
    @InjectRepository(SocialAccount)
    private readonly accountRepository: Repository<SocialAccount>,
    private readonly brandsService: BrandsService,
    private readonly oauthTokens: OauthTokensService,
    private readonly activityLogs: ActivityLogsService,
    private readonly registry: SocialOAuthProviderRegistry,
  ) {
    this.frontendUrl = config.get<string>('FRONTEND_URL') ?? 'http://localhost:5173';
  }

  // --- Public API ---------------------------------------------------------

  async startConnect(
    platform: Platform,
    brandId: string,
    userId: string,
  ): Promise<StartConnectResult> {
    const provider = this.requireProvider(platform);
    await this.brandsService.findOwned(brandId, userId);

    const state = randomBytes(32).toString('hex');
    const pkce = provider.usesPkce ? this.generatePkce() : undefined;

    // Bersihkan state kedaluwarsa (aman di-run tiap connect).
    await this.stateRepository.delete({ expiresAt: LessThanOrEqual(new Date()) });
    await this.stateRepository.save(
      this.stateRepository.create({
        state,
        // Simpan platform (bukan provider.key) supaya callback bisa deteksi
        // platform asli dari state — penting untuk Meta (fb+ig satu provider
        // tapi redirect_uri cuma satu, biasanya /facebook/callback).
        provider: platform,
        verifier: pkce?.verifier ?? null,
        userId,
        brandId,
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      }),
    );

    const url = provider.buildAuthorizationUrl({
      platform,
      state,
      challenge: pkce?.challenge,
      verifier: pkce?.verifier,
    });

    return { url, state };
  }

  async handleCallback(
    routePlatform: Platform,
    code: string,
    state: string,
  ): Promise<{ redirectUrl: string }> {
    const session = this.validateStateFormat(state);

    // Lookup by state only — state.provider tells us actual platform
    // (route platform might differ for Meta FB/IG shared redirect_uri).
    const row = await this.stateRepository.findOne({ where: { state: session } });
    if (!row || !row.userId || !row.brandId) {
      throw new UnauthorizedException('OAuth state tidak valid');
    }

    // Actual platform from state (issued at /connect time)
    const actualPlatform = this.parseStoredPlatform(row.provider) ?? routePlatform;
    const provider = this.requireProvider(actualPlatform);

    const now = new Date();
    const consumed = await this.stateRepository.delete({
      state: session,
      userId: row.userId,
      expiresAt: MoreThan(now),
    });
    if (consumed.affected !== 1) {
      throw new UnauthorizedException('OAuth state kedaluwarsa atau sudah dipakai');
    }

    const token = await provider.exchangeCode({
      platform: actualPlatform,
      code,
      verifier: row.verifier,
    });

    const accounts = await provider.listAvailableAccounts(token, actualPlatform);
    if (accounts.length === 0) {
      throw new BadRequestException(
        `Tidak ada akun ${actualPlatform} yang bisa dihubungkan untuk user ini`,
      );
    }

    const saved = await this.persistAccounts(row.brandId, row.userId, actualPlatform, accounts, token);

    for (const account of saved) {
      await this.activityLogs.log({
        userId: row.userId,
        action: 'connect',
        entity: 'social_accounts',
        entityId: account.id,
        metadata: { platform: actualPlatform, via: 'oauth' },
      });
    }

    const redirectUrl = new URL(
      `/brand/${row.brandId}/connections`,
      this.frontendUrl,
    );
    redirectUrl.searchParams.set('status', 'ok');
    redirectUrl.searchParams.set('platform', actualPlatform);
    redirectUrl.searchParams.set('count', String(saved.length));
    return { redirectUrl: redirectUrl.toString() };
  }

  private parseStoredPlatform(value: string | null | undefined): Platform | null {
    if (!value) return null;
    const known = Object.values(Platform) as string[];
    return known.includes(value) ? (value as Platform) : null;
  }

  // Developer/admin flow: import akun dari User Access Token yang dibuat manual
  // di Meta Graph API Explorer. Dipakai saat OAuth dialog di-production gagal
  // kasih checkbox Pages/IG (mis. karena user bukan Tester, atau IG scope belum
  // di-approve App Review). Token harus sudah long-lived (atau short-lived pun
  // OK — nanti cukup dipakai sekali untuk fetch Page tokens yang lebih tahan).
  async importFromUserToken(
    platform: Platform,
    brandId: string,
    userId: string,
    accessToken: string,
  ): Promise<SocialAccount[]> {
    const provider = this.requireProvider(platform);
    await this.brandsService.findOwned(brandId, userId);

    const token: NormalizedToken = {
      accessToken,
      refreshToken: null,
      expiresAt: null,
      scope: null,
    };

    const accounts = await provider.listAvailableAccounts(token, platform);
    if (accounts.length === 0) {
      throw new BadRequestException(
        `Tidak ada akun ${platform} yang bisa dihubungkan dengan token ini`,
      );
    }

    const saved = await this.persistAccounts(brandId, userId, platform, accounts, token);
    for (const account of saved) {
      await this.activityLogs.log({
        userId,
        action: 'connect',
        entity: 'social_accounts',
        entityId: account.id,
        metadata: { platform, via: 'import_token' },
      });
    }
    return saved;
  }

  // --- Internals ----------------------------------------------------------

  private requireProvider(platform: Platform): SocialOAuthProvider {
    const provider = this.registry.get(platform);
    if (!provider) {
      throw new NotImplementedException(
        `OAuth untuk platform ${platform} belum didukung`,
      );
    }
    return provider;
  }

  private generatePkce(): { verifier: string; challenge: string } {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return { verifier, challenge };
  }

  private validateStateFormat(state: string): string {
    if (
      typeof state !== 'string' ||
      state.length !== STATE_HEX_LENGTH ||
      !/^[a-f0-9]{64}$/i.test(state)
    ) {
      throw new UnauthorizedException('Parameter callback OAuth tidak valid');
    }
    return state;
  }

  private async persistAccounts(
    brandId: string,
    userId: string,
    platform: Platform,
    accounts: AvailableAccount[],
    fallbackToken: NormalizedToken,
  ): Promise<SocialAccount[]> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(SocialAccount);
      const results: SocialAccount[] = [];

      for (const account of accounts) {
        const existing = await repository.findOne({
          where: { brandId, platform, accountId: account.accountId },
        });

        const saved = existing
          ? await repository.save({
              ...existing,
              accountName: account.accountName,
              status: SocialAccountStatus.CONNECTED,
              updatedBy: userId,
            })
          : await repository.save(
              repository.create({
                brandId,
                platform,
                accountName: account.accountName,
                accountId: account.accountId,
                status: SocialAccountStatus.CONNECTED,
                createdBy: userId,
                updatedBy: userId,
              }),
            );

        // Akun yang pernah diputus lalu dihubungkan lagi mendapat baris baru. Pindahkan
        // jadwal dan posting lamanya supaya statistik dan komentarnya tetap terbaca.
        const disconnected = await repository.find({
          where: { brandId, platform, accountId: account.accountId, deletedAt: Not(IsNull()) },
          select: { id: true },
          withDeleted: true,
        });
        if (disconnected.length > 0) {
          await manager.update(
            PostSchedule,
            { socialAccountId: In(disconnected.map((row) => row.id)) },
            { socialAccountId: saved.id },
          );
        }

        await this.oauthTokens.upsert(
          providerOf(platform),
          saved.id,
          {
            accessToken: account.accessToken ?? fallbackToken.accessToken,
            refreshToken: fallbackToken.refreshToken,
            expiredAt: account.expiresAt ?? fallbackToken.expiresAt,
          },
          manager,
        );

        results.push(saved);
      }

      return results;
    });
  }
}
