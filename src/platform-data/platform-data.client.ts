import { BadGatewayException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { Platform, PostType } from '../common/enums.js';

const THREADS_HOST = 'https://graph.threads.net';
const TIMEOUT_MS = 15_000;
const COMMENT_LIMIT = 50;
// Isi untuk komentar tanpa teks (stiker, GIF, foto); platform tidak memberikan gambarnya.
export const MEDIA_COMMENT = '[Stiker atau gambar]';

// Posting yang datanya mau diambil, beserta token akunnya.
export interface PlatformPostRef {
  platform: Platform;
  accountId: string;
  platformPostId: string;
  postType: PostType;
  accessToken: string;
}

// Hanya berisi angka yang benar-benar diberikan platform; yang tidak ada = undefined.
export interface PostMetrics {
  views?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
}

export interface PlatformComment {
  platformCommentId: string;
  authorName: string;
  message: string;
  commentedAt: Date;
}

// permission = izin belum diberikan; expired = akun harus dihubungkan ulang.
export type PlatformIssue = 'permission' | 'expired' | 'error';

export class PlatformDataError extends Error {
  constructor(
    readonly issue: PlatformIssue,
    message: string,
  ) {
    super(message);
  }
}

export interface MetricsResult {
  metrics: PostMetrics;
  issue: PlatformIssue | null;
}

type Json = Record<string, any>;

// Membaca statistik dan komentar posting dari API platform, serta mengirim balasan komentar.
@Injectable()
export class PlatformDataClient {
  private readonly logger = new Logger(PlatformDataClient.name);
  private readonly graph: string;

  constructor(config: ConfigService) {
    this.graph = `https://graph.facebook.com/${config.get<string>('META_GRAPH_VERSION') ?? 'v21.0'}`;
  }

  async fetchMetrics(post: PlatformPostRef): Promise<MetricsResult> {
    switch (post.platform) {
      case Platform.FACEBOOK:
        return await this.facebookMetrics(post);
      case Platform.INSTAGRAM:
        return await this.instagramMetrics(post);
      case Platform.THREADS:
        return await this.threadsMetrics(post);
    }
  }

  async fetchComments(post: PlatformPostRef): Promise<PlatformComment[]> {
    const access_token = post.accessToken;
    let rows: Json[];
    if (post.platform === Platform.FACEBOOK) {
      const id = await this.facebookPostId(post);
      rows = await this.list(`${this.graph}/${id}/comments`, {
        fields: 'id,from{id,name},message,created_time',
        order: 'reverse_chronological',
        limit: COMMENT_LIMIT,
        access_token,
      });
      rows = rows.filter((row) => row.from?.id !== post.accountId);
    } else if (post.platform === Platform.INSTAGRAM) {
      rows = await this.list(`${this.graph}/${post.platformPostId}/comments`, {
        fields: 'id,from,username,text,timestamp',
        limit: COMMENT_LIMIT,
        access_token,
      });
      rows = rows.filter((row) => row.from?.id !== post.accountId);
    } else {
      rows = await this.list(`${THREADS_HOST}/${post.platformPostId}/replies`, {
        fields: 'id,username,text,timestamp,is_reply_owned_by_me',
        limit: COMMENT_LIMIT,
        access_token,
      });
      rows = rows.filter((row) => row.is_reply_owned_by_me !== true);
    }

    const comments: PlatformComment[] = [];
    for (const row of rows) {
      const message = String(row.message ?? row.text ?? '').trim() || MEDIA_COMMENT;
      const commentedAt = new Date(row.created_time ?? row.timestamp);
      if (!row.id || Number.isNaN(commentedAt.getTime())) continue;
      const author = row.username ? `@${row.username}` : (row.from?.name ?? 'Pengguna');
      comments.push({
        platformCommentId: String(row.id),
        authorName: String(author).slice(0, 150),
        message,
        commentedAt,
      });
    }
    return comments;
  }

  // Mengirim balasan ke platform; mengembalikan ID balasannya.
  async replyToComment(
    target: { platform: Platform; accountId: string; accessToken: string },
    platformCommentId: string,
    text: string,
  ): Promise<string> {
    const access_token = target.accessToken;
    try {
      let result: Json;
      if (target.platform === Platform.FACEBOOK) {
        result = await this.post(`${this.graph}/${platformCommentId}/comments`, {
          message: text,
          access_token,
        });
      } else if (target.platform === Platform.INSTAGRAM) {
        result = await this.post(`${this.graph}/${platformCommentId}/replies`, {
          message: text,
          access_token,
        });
      } else {
        const container = await this.post(`${THREADS_HOST}/${target.accountId}/threads`, {
          media_type: 'TEXT',
          text,
          reply_to_id: platformCommentId,
          access_token,
        });
        result = await this.post(`${THREADS_HOST}/${target.accountId}/threads_publish`, {
          creation_id: String(container.id),
          access_token,
        });
      }
      if (!result?.id) throw new PlatformDataError('error', 'ID balasan kosong');
      return String(result.id);
    } catch (error) {
      if (error instanceof PlatformDataError && error.issue !== 'error') {
        throw new ForbiddenException(
          error.issue === 'expired'
            ? 'Koneksi akun sudah berakhir. Hubungkan ulang akunnya di Profil.'
            : 'Akun ini belum memberi izin membalas komentar.',
        );
      }
      throw new BadGatewayException('Balasan gagal dikirim. Coba lagi nanti.');
    }
  }

  // ---------- per platform ----------

  private async facebookMetrics(post: PlatformPostRef): Promise<MetricsResult> {
    const id = await this.facebookPostId(post);
    const access_token = post.accessToken;
    // Interaksi dan tayangan butuh izin berbeda, jadi diminta terpisah.
    const [engagement, insights] = await Promise.allSettled([
      this.get(`${this.graph}/${id}`, {
        fields:
          'reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares',
        access_token,
      }),
      this.insights(`${this.graph}/${id}/insights`, {
        metric: 'post_media_view,post_total_media_view_unique',
        period: 'lifetime',
        access_token,
      }),
    ]);
    const metrics: PostMetrics = {};
    if (engagement.status === 'fulfilled') {
      metrics.likes = toCount(engagement.value.reactions?.summary?.total_count);
      metrics.comments = toCount(engagement.value.comments?.summary?.total_count);
      metrics.shares = toCount(engagement.value.shares?.count) ?? 0;
    }
    if (insights.status === 'fulfilled') {
      metrics.views = insights.value.post_media_view;
      metrics.reach = insights.value.post_total_media_view_unique;
    }
    return { metrics, issue: firstIssue(insights, engagement) };
  }

  private async instagramMetrics(post: PlatformPostRef): Promise<MetricsResult> {
    const access_token = post.accessToken;
    const url = `${this.graph}/${post.platformPostId}`;
    const story = post.postType === PostType.STORY;
    const [insights] = await Promise.allSettled([
      this.insights(`${url}/insights`, {
        metric: story ? 'views,reach,replies,shares' : 'views,reach,likes,comments,shares,saved',
        access_token,
      }),
    ]);
    if (insights.status === 'fulfilled') {
      const value = insights.value;
      return {
        metrics: {
          views: value.views,
          reach: value.reach,
          likes: value.likes,
          comments: story ? value.replies : value.comments,
          shares: value.shares,
          saves: value.saved,
        },
        issue: null,
      };
    }
    // Tanpa izin insights, jumlah like dan komentar masih bisa dibaca.
    const [basic] = await Promise.allSettled([
      this.get(url, { fields: 'like_count,comments_count', access_token }),
    ]);
    return {
      metrics:
        basic.status === 'fulfilled'
          ? { likes: toCount(basic.value.like_count), comments: toCount(basic.value.comments_count) }
          : {},
      issue: firstIssue(insights),
    };
  }

  private async threadsMetrics(post: PlatformPostRef): Promise<MetricsResult> {
    const [insights] = await Promise.allSettled([
      this.insights(`${THREADS_HOST}/${post.platformPostId}/insights`, {
        metric: 'views,likes,replies,reposts,quotes,shares',
        access_token: post.accessToken,
      }),
    ]);
    if (insights.status === 'rejected') return { metrics: {}, issue: firstIssue(insights) };
    const value = insights.value;
    return {
      metrics: {
        views: value.views, // Threads tidak menyediakan angka jangkauan
        likes: value.likes,
        comments: value.replies,
        shares: (value.reposts ?? 0) + (value.quotes ?? 0) + (value.shares ?? 0),
      },
      issue: null,
    };
  }

  // Publish video mengembalikan ID video; statistik butuh ID posting "<pageId>_<postId>".
  private async facebookPostId(post: PlatformPostRef): Promise<string> {
    if (post.platformPostId.includes('_')) return post.platformPostId;
    const video = await this.get(`${this.graph}/${post.platformPostId}`, {
      fields: 'post_id',
      access_token: post.accessToken,
    });
    if (!video.post_id) return post.platformPostId;
    const id = String(video.post_id);
    return id.includes('_') ? id : `${post.accountId}_${id}`;
  }

  // ---------- HTTP ----------

  private async insights(url: string, params: Json): Promise<Record<string, number | undefined>> {
    const values: Record<string, number | undefined> = {};
    for (const item of await this.list(url, params)) {
      values[item.name] = toCount(item.total_value?.value ?? item.values?.at?.(-1)?.value);
    }
    return values;
  }

  private async list(url: string, params: Json): Promise<Json[]> {
    const body = await this.get(url, params);
    return Array.isArray(body?.data) ? body.data : [];
  }

  private async get(url: string, params: Json): Promise<Json> {
    try {
      return (await axios.get(url, { params, timeout: TIMEOUT_MS, maxRedirects: 0 })).data ?? {};
    } catch (error) {
      throw this.toPlatformError(url, error);
    }
  }

  private async post(url: string, params: Record<string, string>): Promise<Json> {
    try {
      const response = await axios.post(url, new URLSearchParams(params).toString(), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: TIMEOUT_MS,
        maxRedirects: 0,
      });
      return response.data ?? {};
    } catch (error) {
      throw this.toPlatformError(url, error);
    }
  }

  private toPlatformError(url: string, error: unknown): PlatformDataError {
    const response = axios.isAxiosError(error) ? error.response : undefined;
    const detail = response?.data?.error;
    const message = String(detail?.message ?? (error as Error).message);
    // Jangan log objek error utuh: parameternya memuat access token.
    this.logger.warn(
      `${url} gagal. status=${response?.status ?? 'n/a'} code=${detail?.code ?? 'n/a'} message=${message}`,
    );
    return new PlatformDataError(classifyGraphError(response?.status, detail?.code, message), message);
  }
}

// Kode error Graph API: 190 = token tidak berlaku; 3, 10, 200-299 = izin kurang.
// Balasan komentar Instagram tanpa izin memakai kode umum 100 dengan pesan "(#100) Missing Permission".
export function classifyGraphError(status?: number, code?: number, message = ''): PlatformIssue {
  if (code === 190) return 'expired';
  if (code === 100 && /^\(#100\) missing permission/i.test(message)) return 'permission';
  if (code === 3 || code === 10 || (code !== undefined && code >= 200 && code <= 299)) {
    return 'permission';
  }
  if (status === 401) return 'expired';
  if (status === 403) return 'permission';
  return 'error';
}

function firstIssue(...results: PromiseSettledResult<unknown>[]): PlatformIssue | null {
  for (const result of results) {
    if (result.status === 'rejected') {
      return result.reason instanceof PlatformDataError ? result.reason.issue : 'error';
    }
  }
  return null;
}

function toCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : undefined;
}
