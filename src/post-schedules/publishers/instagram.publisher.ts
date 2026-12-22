import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';
import { MediaType, Platform, PostType } from '../../common/enums.js';
import { OauthTokensService } from '../../oauth-tokens/oauth-tokens.service.js';
import { PostSchedule } from '../entities/post-schedule.entity.js';
import { PlatformPublisher, PublishResult } from './platform-publisher.js';
import {
  ResolvedMedia,
  buildCaptionText,
  requireAccessToken,
  requireCarousel,
  requireSingleImage,
  requireSingleVideo,
  resolveMedia,
} from './publish-helpers.js';

interface IGErrorEnvelope {
  error?: { message?: string; type?: string; code?: number; fbtrace_id?: string };
}

interface IGContainerResponse {
  id?: string;
}

interface IGContainerStatus {
  status_code?: 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED';
}

interface IGPublishResponse {
  id?: string;
}

// Polling parameters untuk container video/reel yang masih diproses.
const STATUS_POLL_INTERVAL_MS = 5_000;
const STATUS_POLL_MAX_ATTEMPTS = 24; // ~2 menit

@Injectable()
export class InstagramPublisher extends PlatformPublisher {
  private readonly logger = new Logger(InstagramPublisher.name);
  private readonly graphVersion: string;

  constructor(
    config: ConfigService,
    private readonly oauthTokens: OauthTokensService,
  ) {
    super();
    this.graphVersion = config.get<string>('META_GRAPH_VERSION') ?? 'v21.0';
  }

  async publish(schedule: PostSchedule): Promise<PublishResult> {
    const igUserId = schedule.socialAccount.accountId;
    const accessToken = await requireAccessToken(
      this.oauthTokens,
      Platform.INSTAGRAM,
      schedule.socialAccountId,
    );
    const caption = buildCaptionText(schedule);
    const media = resolveMedia(schedule);

    if (media.length === 0) {
      throw new BadRequestException(
        'Instagram tidak mendukung post text-only; sertakan minimal satu media',
      );
    }

    const containerId = await this.createContainer(
      igUserId,
      caption,
      media,
      schedule.postType,
      accessToken,
    );
    await this.waitUntilReady(containerId, accessToken);
    return this.publishContainer(igUserId, containerId, accessToken);
  }

  // --- Container creation -------------------------------------------------

  private async createContainer(
    igUserId: string,
    caption: string,
    media: ResolvedMedia[],
    postType: PostType,
    accessToken: string,
  ): Promise<string> {
    if (postType === PostType.STORY) {
      // IG Story: single image atau video, media_type=STORIES. Caption diabaikan
      // oleh Graph API untuk Stories (Story tidak punya caption teks reguler).
      if (media.length !== 1) {
        throw new BadRequestException(
          'Instagram Story membutuhkan tepat satu media',
        );
      }
      const single = media[0];
      if (single.type === MediaType.IMAGE) {
        return this.createSingleContainer(
          igUserId,
          { media_type: 'STORIES', image_url: single.url },
          accessToken,
        );
      }
      return this.createSingleContainer(
        igUserId,
        { media_type: 'STORIES', video_url: single.url },
        accessToken,
      );
    }

    if (postType === PostType.REEL) {
      const video = requireSingleVideo(media);
      return this.createSingleContainer(
        igUserId,
        {
          media_type: 'REELS',
          video_url: video.url,
          caption,
        },
        accessToken,
      );
    }

    // POST.
    if (media.length === 1) {
      const single = media[0];
      if (single.type === MediaType.IMAGE) {
        requireSingleImage(media);
        return this.createSingleContainer(
          igUserId,
          { image_url: single.url, caption },
          accessToken,
        );
      }
      requireSingleVideo(media);
      return this.createSingleContainer(
        igUserId,
        {
          media_type: 'VIDEO',
          video_url: single.url,
          caption,
        },
        accessToken,
      );
    }

    // Carousel 2–10.
    const items = requireCarousel(media);
    const childIds: string[] = [];
    for (const item of items) {
      const childParams: Record<string, string> =
        item.type === MediaType.IMAGE
          ? { image_url: item.url, is_carousel_item: 'true' }
          : { media_type: 'VIDEO', video_url: item.url, is_carousel_item: 'true' };
      const childId = await this.createSingleContainer(igUserId, childParams, accessToken);
      if (item.type === MediaType.VIDEO) {
        await this.waitUntilReady(childId, accessToken);
      }
      childIds.push(childId);
    }

    return this.createSingleContainer(
      igUserId,
      {
        media_type: 'CAROUSEL',
        children: childIds.join(','),
        caption,
      },
      accessToken,
    );
  }

  private async createSingleContainer(
    igUserId: string,
    params: Record<string, string>,
    accessToken: string,
  ): Promise<string> {
    const data = await this.post<IGContainerResponse>(
      `/${this.graphVersion}/${igUserId}/media`,
      { ...params, access_token: accessToken },
      'create media container',
    );
    if (!data.id) {
      throw new BadGatewayException('Instagram tidak mengembalikan id container');
    }
    return data.id;
  }

  // --- Polling status container ------------------------------------------

  private async waitUntilReady(containerId: string, accessToken: string): Promise<void> {
    for (let attempt = 0; attempt < STATUS_POLL_MAX_ATTEMPTS; attempt += 1) {
      const status = await this.getStatus(containerId, accessToken);
      switch (status.status_code) {
        case 'FINISHED':
          return;
        case 'ERROR':
          throw new BadGatewayException(
            `Instagram gagal memproses media (container ${containerId})`,
          );
        case 'EXPIRED':
          throw new BadGatewayException(
            `Container Instagram ${containerId} expired sebelum publish`,
          );
        case 'PUBLISHED':
          return;
        default:
          await sleep(STATUS_POLL_INTERVAL_MS);
      }
    }
    throw new BadGatewayException(
      `Timeout menunggu Instagram memproses media (container ${containerId})`,
    );
  }

  private async getStatus(
    containerId: string,
    accessToken: string,
  ): Promise<IGContainerStatus> {
    try {
      const response = await axios.get<IGContainerStatus>(
        `https://graph.facebook.com/${this.graphVersion}/${containerId}`,
        {
          params: { fields: 'status_code', access_token: accessToken },
          timeout: 30_000,
          maxRedirects: 0,
        },
      );
      return response.data ?? {};
    } catch (error) {
      if (axios.isAxiosError(error)) {
        this.logger.warn(
          `Instagram status check gagal. status=${error.response?.status ?? 'n/a'}`,
        );
      }
      throw new BadGatewayException('Gagal cek status container Instagram');
    }
  }

  // --- Publish container ------------------------------------------------

  private async publishContainer(
    igUserId: string,
    containerId: string,
    accessToken: string,
  ): Promise<PublishResult> {
    const data = await this.post<IGPublishResponse>(
      `/${this.graphVersion}/${igUserId}/media_publish`,
      { creation_id: containerId, access_token: accessToken },
      'publish container',
    );
    if (!data.id) {
      throw new BadGatewayException('Instagram tidak mengembalikan id media');
    }
    // IG Graph API tidak memberi permalink langsung; FE bisa panggil
    // GET /{media-id}?fields=permalink saat perlu. Simpan null di sini.
    return {
      platformPostId: data.id,
      platformUrl: null,
    };
  }

  // --- HTTP helper ------------------------------------------------------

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
        const axiosError = error as AxiosError<IGErrorEnvelope>;
        const message =
          axiosError.response?.data?.error?.message ?? axiosError.message;
        this.logger.warn(
          `Instagram Graph ${operation} gagal. status=${axiosError.response?.status ?? 'n/a'} message=${message}`,
        );
      }
      throw new BadGatewayException(`Gagal ${operation} ke Instagram Graph`);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
