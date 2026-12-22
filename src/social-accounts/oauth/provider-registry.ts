import { Injectable } from '@nestjs/common';
import { Platform } from '../../common/enums.js';
import { SocialOAuthProvider } from './types.js';

// Registry singleton untuk provider OAuth sosial. Provider konkret (Meta, TikTok,
// dst.) ditambahkan di PR berikutnya lewat `register()`. Dipisahkan dari service
// supaya dependency Nest-nya satu arah: provider tidak bergantung pada service.
@Injectable()
export class SocialOAuthProviderRegistry {
  private readonly byPlatform = new Map<Platform, SocialOAuthProvider>();

  register(provider: SocialOAuthProvider): void {
    for (const platform of provider.supportedPlatforms) {
      if (this.byPlatform.has(platform)) {
        throw new Error(
          `Provider OAuth sosial untuk platform ${platform} sudah terdaftar`,
        );
      }
      this.byPlatform.set(platform, provider);
    }
  }

  get(platform: Platform): SocialOAuthProvider | null {
    return this.byPlatform.get(platform) ?? null;
  }

  // Dipakai endpoint diagnostik: daftar platform yang sudah punya provider aktif.
  supportedPlatforms(): Platform[] {
    return Array.from(this.byPlatform.keys()).sort();
  }
}
