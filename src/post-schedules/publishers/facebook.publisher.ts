import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';
import { MediaType, Platform } from '../../common/enums.js';
import { OauthTokensService } from '../../oauth-tokens/oauth-tokens.service.js';
import { PostSchedule } from '../entities/post-schedule.entity.js';
import { PlatformPublisher, PublishResult } from './platform-publisher.js';
import {
  ResolvedMedia,
  buildCaptionText,
  requireAccessToken,
  resolveMedia,
} from './publish-helpers.js';

interface FacebookErrorEnvelope {
  error?: { message?: string; type?: string; code?: number; fbtrace_id?: string };
}

interface FacebookPostResponse {
  id?: string;
  post_id?: string;
}

// Publisher Facebook Page: text-only, single photo, single video, multi-photo
// (dibungkus jadi satu post menggunakan unpublished photos + /feed).
@Injectable()
export class FacebookPublisher extends PlatformPublisher {
  private readonly logger = new Logger(FacebookPublisher.name);
  private readonly graphVersion: string;

  constructor(
    config: ConfigService,
    private readonly oauthTokens: OauthTokensService,
  ) {
    super();
    this.graphVersion = config.get<string>('META_GRAPH_VERSION') ?? 'v21.0';
  }

  async publish(schedule: PostSchedule): Promise<PublishResult> {
    const pageId = schedule.socialAccount.accountId;
    const accessToken = await requireAccessToken(
      this.oauthTokens,
      Platform.FACEBOOK,
      schedule.socialAccountId,
    );
    const caption = buildCaptionText(schedule);
    const media = resolveMedia(schedule);

    if (media.length === 0) {
      return this.publishText(pageId, caption, accessToken);
    }
    if (media.length === 1 && media[0].type === MediaType.IMAGE) {
      return this.publishPhoto(pageId, caption, media[0], accessToken);
    }
    if (media.length === 1 && media[0].type === MediaType.VIDEO) {
      return this.publishVideo(pageId, caption, media[0], accessToken);
    }
    if (media.every((m) => m.type === MediaType.IMAGE)) {
      return this.publishMultiPhoto(pageId, caption, media, accessToken);
    }
    throw new BadRequestException(
      'Kombinasi media untuk Facebook belum didukung (video carousel/mixed)',
    );
  }

  // --- Varian post --------------------------------------------------------

  private async publishText(
    pageId: string,
    message: string,
    accessToken: string,
  ): Promise<PublishResult> {
    if (!message) {
      throw new BadRequestException('Post text-only harus punya caption');
    }
    const data = await this.post<FacebookPostResponse>(
      `/${this.graphVersion}/${pageId}/feed`,
      { message, access_token: accessToken },
      'text post',
    );
    return this.toResult(pageId, data);
  }

  private async publishPhoto(
    pageId: string,
    caption: string,
    media: ResolvedMedia,
    accessToken: string,
  ): Promise<PublishResult> {
    const data = await this.post<FacebookPostResponse>(
      `/${this.graphVersion}/${pageId}/photos`,
      {
        url: media.url,
        caption,
        access_token: accessToken,
      },
      'photo post',
    );
    // /photos mengembalikan {id, post_id}; post_id yang dipakai untuk membuka
    // di feed.
    return this.toResult(pageId, data);
  }

  private async publishVideo(
    pageId: string,
    description: string,
    media: ResolvedMedia,
    accessToken: string,
  ): Promise<PublishResult> {
    // Video via file_url (Facebook akan fetch dari URL kita). Prosesnya async
    // di sisi Facebook, tapi {id} langsung tersedia dan post muncul di feed
    // setelah encoding selesai.
    const data = await this.post<FacebookPostResponse>(
      `/${this.graphVersion}/${pageId}/videos`,
      {
        file_url: media.url,
        description,
        access_token: accessToken,
      },
      'video post',
    );
    return this.toResult(pageId, data);
  }

  private async publishMultiPhoto(
    pageId: string,
    message: string,
    media: ResolvedMedia[],
    accessToken: string,
  ): Promise<PublishResult> {
    // 1. Upload semua foto sebagai unpublished (published=false) -> dapat id.
    const childIds: string[] = [];
    for (const item of media) {
      const data = await this.post<FacebookPostResponse>(
        `/${this.graphVersion}/${pageId}/photos`,
        {
          url: item.url,
          published: 'false',
          access_token: accessToken,
        },
        'upload carousel item',
      );
      if (!data.id) {
        throw new BadGatewayException(
          'Facebook tidak mengembalikan id untuk foto carousel',
        );
      }
      childIds.push(data.id);
    }

    // 2. Buat feed post yang attach ke semua foto.
    const attachedMedia = childIds.reduce<Record<string, string>>((acc, id, index) => {
      acc[`attached_media[${index}]`] = JSON.stringify({ media_fbid: id });
      return acc;
    }, {});
    const data = await this.post<FacebookPostResponse>(
      `/${this.graphVersion}/${pageId}/feed`,
      {
        message,
        access_token: accessToken,
        ...attachedMedia,
      },
      'multi-photo feed',
    );
    return this.toResult(pageId, data);
  }

  // --- Helpers ------------------------------------------------------------

  private toResult(pageId: string, data: FacebookPostResponse): PublishResult {
    const postId = data.post_id ?? data.id;
    if (!postId) {
      throw new BadGatewayException('Facebook tidak mengembalikan id post');
    }
    return {
      platformPostId: postId,
      platformUrl: `https://www.facebook.com/${postId}`,
    };
  }

  private async post<T>(
    path: string,
    params: Record<string, string>,
    operation: string,
  ): Promise<T> {
    try {
      const response = await axios.post<T>(
        `https://graph.facebook.com${path}`,
        new URLSearchParams(params).toString(),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 60_000,
          maxRedirects: 0,
        },
      );
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const axiosError = error as AxiosError<FacebookErrorEnvelope>;
        const status = axiosError.response?.status;
        const message =
          axiosError.response?.data?.error?.message ?? axiosError.message;
        this.logger.warn(
          `Facebook Graph ${operation} gagal. status=${status ?? 'n/a'} message=${message}`,
        );
      }
      throw new BadGatewayException(`Gagal ${operation} ke Facebook Graph`);
    }
  }
}
