import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { MediaType, OAuthProvider, Platform } from '../../common/enums.js';
import { publicUrl } from '../../common/utils/storage.js';
import { OauthTokensService } from '../../oauth-tokens/oauth-tokens.service.js';
import { PostSchedule } from '../entities/post-schedule.entity.js';
import { PostScheduleMedia } from '../entities/post-schedule-media.entity.js';

// ---- Caption ---------------------------------------------------------------

// Gabungkan caption + hashtags. Hashtag disimpan tanpa tanda '#' di tabel; kita
// prefix di sini.
export function buildCaptionText(schedule: PostSchedule): string {
  const caption = schedule.caption;
  if (!caption) return '';
  const body = caption.caption?.trim() ?? '';
  const tags = (caption.hashtags ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => `#${t}`)
    .join(' ');
  if (body && tags) return `${body}\n\n${tags}`;
  return body || tags;
}

// ---- Media -----------------------------------------------------------------

export interface ResolvedMedia {
  storageKey: string;
  url: string;
  mimeType: string;
  type: MediaType;
}

export function sortedMedia(schedule: PostSchedule): PostScheduleMedia[] {
  return [...(schedule.media ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
}

export function resolveMedia(schedule: PostSchedule): ResolvedMedia[] {
  return sortedMedia(schedule).map((item) => {
    const asset = item.mediaAsset;
    const url = publicUrl(asset.storageKey);
    if (!url) {
      throw new BadRequestException(
        `Media ${asset.id} tidak punya storage_key — tidak bisa dipublish`,
      );
    }
    return {
      storageKey: asset.storageKey,
      url,
      mimeType: asset.mimeType,
      type: asset.type,
    };
  });
}

// ---- Token -----------------------------------------------------------------

// Setiap publisher memanggil ini. Token disimpan per social_account.id dengan
// provider = platform (FB/IG/Threads), bukan akun user.
export async function requireAccessToken(
  oauthTokens: OauthTokensService,
  platform: Platform,
  socialAccountId: string,
): Promise<string> {
  const providerKey = providerKeyForPlatform(platform);
  const token = await oauthTokens.getDecrypted(providerKey, socialAccountId);
  if (!token) {
    throw new UnauthorizedException(
      `Token OAuth untuk akun ${socialAccountId} tidak ditemukan. Hubungkan ulang akun.`,
    );
  }
  if (token.expiredAt && token.expiredAt.getTime() <= Date.now()) {
    throw new UnauthorizedException(
      `Token OAuth untuk akun ${socialAccountId} sudah expired. Hubungkan ulang akun.`,
    );
  }
  return token.accessToken;
}

function providerKeyForPlatform(platform: Platform): OAuthProvider {
  switch (platform) {
    case Platform.FACEBOOK:
      return OAuthProvider.FACEBOOK;
    case Platform.INSTAGRAM:
      return OAuthProvider.INSTAGRAM;
    case Platform.THREADS:
      return OAuthProvider.THREADS;
    default:
      throw new BadRequestException(
        `Platform ${platform} tidak punya mapping OAuth provider`,
      );
  }
}

// ---- Validasi media umum ---------------------------------------------------

export function requireSingleImage(media: ResolvedMedia[]): ResolvedMedia {
  if (media.length !== 1) {
    throw new BadRequestException('Dibutuhkan tepat satu media');
  }
  if (media[0].type !== MediaType.IMAGE) {
    throw new BadRequestException('Media harus berupa gambar');
  }
  return media[0];
}

export function requireSingleVideo(media: ResolvedMedia[]): ResolvedMedia {
  if (media.length !== 1) {
    throw new BadRequestException('Dibutuhkan tepat satu media');
  }
  if (media[0].type !== MediaType.VIDEO) {
    throw new BadRequestException('Media harus berupa video');
  }
  return media[0];
}

// IG carousel: 2–10 item, campur image & video diperbolehkan.
export function requireCarousel(media: ResolvedMedia[]): ResolvedMedia[] {
  if (media.length < 2 || media.length > 10) {
    throw new BadRequestException('Carousel membutuhkan 2–10 media');
  }
  return media;
}
