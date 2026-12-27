import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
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

interface ThreadsErrorEnvelope {
  error?: { message?: string; type?: string; code?: number };
  error_message?: string;
}

interface ThreadsContainerResponse {
  id?: string;
}

interface ThreadsContainerStatus {
  status?: 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED';
}

interface ThreadsPublishResponse {
  id?: string;
}

const THREADS_GRAPH_HOST = 'https://graph.threads.net';
const STATUS_POLL_INTERVAL_MS = 5_000;
const STATUS_POLL_MAX_ATTEMPTS = 24; // ~2 menit
const THREADS_MAX_TEXT_LENGTH = 500;

// Threads: text post, single image, single video. Carousel belum disupport
// Threads API versi publik.
@Injectable()
export class ThreadsPublisher extends PlatformPublisher {
  private readonly logger = new Logger(ThreadsPublisher.name);

  constructor(private readonly oauthTokens: OauthTokensService) {
    super();
  }

  async publish(schedule: PostSchedule): Promise<PublishResult> {
    const userId = schedule.socialAccount.accountId;
    const accessToken = await requireAccessToken(
      this.oauthTokens,
      Platform.THREADS,
      schedule.socialAccountId,
    );
    const text = this.truncateForThreads(buildCaptionText(schedule));
    const media = resolveMedia(schedule);

    if (media.length > 1) {
      throw new BadRequestException(
        'Threads belum mendukung carousel; gunakan satu media saja',
      );
    }

    const containerId = await this.createContainer(userId, text, media[0], accessToken);

    if (media[0]?.type === MediaType.VIDEO) {
      await this.waitUntilReady(containerId, accessToken);
    }

    return this.publishContainer(userId, containerId, accessToken);
  }

  // --- Container ---------------------------------------------------------

  private async createContainer(
    userId: string,
    text: string,
    media: ResolvedMedia | undefined,
    accessToken: string,
  ): Promise<string> {
    const params: Record<string, string> = {
      access_token: accessToken,
    };

    if (text) params.text = text;

    if (!media) {
      if (!text) {
        throw new BadRequestException(
          'Post Threads harus punya text atau media',
        );
      }
      params.media_type = 'TEXT';
    } else if (media.type === MediaType.IMAGE) {
      params.media_type = 'IMAGE';
      params.image_url = media.url;
    } else {
      params.media_type = 'VIDEO';
      params.video_url = media.url;
    }

    const data = await this.post<ThreadsContainerResponse>(
      `${THREADS_GRAPH_HOST}/${userId}/threads`,
      params,
      'create container',
    );
    if (!data.id) {
      throw new BadGatewayException('Threads tidak mengembalikan id container');
    }
    return data.id;
  }

  private async waitUntilReady(containerId: string, accessToken: string): Promise<void> {
    for (let attempt = 0; attempt < STATUS_POLL_MAX_ATTEMPTS; attempt += 1) {
      const status = await this.getStatus(containerId, accessToken);
      switch (status.status) {
        case 'FINISHED':
          return;
        case 'ERROR':
          throw new BadGatewayException(
            `Threads gagal memproses media (container ${containerId})`,
          );
        case 'EXPIRED':
          throw new BadGatewayException(
            `Container Threads ${containerId} expired sebelum publish`,
          );
        case 'PUBLISHED':
          return;
        default:
          await sleep(STATUS_POLL_INTERVAL_MS);
      }
    }
    throw new BadGatewayException(
      `Timeout menunggu Threads memproses media (container ${containerId})`,
    );
  }

  private async getStatus(
    containerId: string,
    accessToken: string,
  ): Promise<ThreadsContainerStatus> {
    try {
      const response = await axios.get<ThreadsContainerStatus>(
        `${THREADS_GRAPH_HOST}/${containerId}`,
        {
          params: { fields: 'status', access_token: accessToken },
          timeout: 30_000,
          maxRedirects: 0,
        },
      );
      return response.data ?? {};
    } catch (error) {
      if (axios.isAxiosError(error)) {
        this.logger.warn(
          `Threads status check gagal. status=${error.response?.status ?? 'n/a'}`,
        );
      }
      throw new BadGatewayException('Gagal cek status container Threads');
    }
  }

  // --- Publish -----------------------------------------------------------

  private async publishContainer(
    userId: string,
    containerId: string,
    accessToken: string,
  ): Promise<PublishResult> {
    const data = await this.post<ThreadsPublishResponse>(
      `${THREADS_GRAPH_HOST}/${userId}/threads_publish`,
      { creation_id: containerId, access_token: accessToken },
      'publish container',
    );
    if (!data.id) {
      throw new BadGatewayException('Threads tidak mengembalikan id post');
    }
    return {
      platformPostId: data.id,
      // Threads Graph API tidak memberi permalink langsung; bisa diambil lewat
      // GET /{thread-id}?fields=permalink setelah publish bila dibutuhkan.
      platformUrl: null,
    };
  }

  // Threads API batasi max 500 karakter. Kalau caption lebih panjang
  // (biasanya karena auto-caption AI + hashtag), potong sampai batas +
  // tambahkan "…" di akhir. Caption kosong dibiarkan supaya validasi di
  // createContainer yang handle (text atau media wajib ada).
  private truncateForThreads(text: string): string {
    if (!text) return text;
    if (text.length <= THREADS_MAX_TEXT_LENGTH) return text;
    const truncated = text.slice(0, THREADS_MAX_TEXT_LENGTH - 1).trimEnd();
    this.logger.warn(
      `Caption Threads dipotong dari ${text.length} ke ${truncated.length + 1} karakter (limit ${THREADS_MAX_TEXT_LENGTH}).`,
    );
    return `${truncated}…`;
  }

  // --- HTTP --------------------------------------------------------------

  private async post<T>(
    url: string,
    params: Record<string, string>,
    operation: string,
  ): Promise<T> {
    try {
      const response = await axios.post<T>(
        url,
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
        const axiosError = error as AxiosError<ThreadsErrorEnvelope>;
        const message =
          axiosError.response?.data?.error?.message ??
          axiosError.response?.data?.error_message ??
          axiosError.message;
        this.logger.warn(
          `Threads ${operation} gagal. status=${axiosError.response?.status ?? 'n/a'} message=${message}`,
        );
      }
      throw new BadGatewayException(`Gagal ${operation} ke Threads`);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
