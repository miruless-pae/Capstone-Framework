import {
  BadGatewayException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';
import { Platform } from '../../../common/enums.js';
import { SocialOAuthProviderRegistry } from '../provider-registry.js';
import type {
  AvailableAccount,
  BuildAuthorizationUrlInput,
  ExchangeCodeInput,
  NormalizedToken,
  SocialOAuthProvider,
  TokenHealth,
} from '../types.js';

// Threads butuh app registration terpisah di Meta Developers (meskipun masih
// milik ekosistem Meta). Host OAuth dan Graph-nya juga berbeda dari Facebook
// (threads.net / graph.threads.net), jadi dipisah dari MetaOAuthProvider.

interface ThreadsTokenResponse {
  access_token: string;
  user_id?: string | number;
  token_type?: string;
  expires_in?: number;
}

interface ThreadsErrorEnvelope {
  error?: {
    message?: string;
    type?: string;
    code?: number;
  };
  error_message?: string;
  error_type?: string;
}

interface ThreadsMeResponse {
  id: string;
  username?: string;
  name?: string;
}

// Izin tambahan untuk Wawasan dan balas komentar (threads_manage_insights, threads_read_replies,
// threads_manage_replies) diisi lewat THREADS_EXTRA_SCOPES setelah diaktifkan di dashboard Meta;
// meminta izin yang belum aktif membuat login Threads gagal.
const THREADS_SCOPES = ['threads_basic', 'threads_content_publish'];
const THREADS_AUTH_HOST = 'https://threads.net';
const THREADS_GRAPH_HOST = 'https://graph.threads.net';

@Injectable()
export class ThreadsOAuthProvider implements SocialOAuthProvider, OnModuleInit {
  readonly key = 'threads';
  readonly supportedPlatforms = [Platform.THREADS] as const;
  readonly usesPkce = false;

  private readonly logger = new Logger(ThreadsOAuthProvider.name);
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly redirectUri: string;
  private readonly scopes: string[];
  private readonly configured: boolean;

  constructor(
    config: ConfigService,
    private readonly registry: SocialOAuthProviderRegistry,
  ) {
    this.appId = config.get<string>('THREADS_APP_ID') ?? '';
    this.appSecret = config.get<string>('THREADS_APP_SECRET') ?? '';
    this.redirectUri = config.get<string>('THREADS_REDIRECT_URI') ?? '';
    const extra = (config.get<string>('THREADS_EXTRA_SCOPES') ?? '')
      .split(',')
      .map((scope) => scope.trim())
      .filter(Boolean);
    this.scopes = [...new Set([...THREADS_SCOPES, ...extra])];
    this.configured = !!(this.appId && this.appSecret && this.redirectUri);
  }

  onModuleInit(): void {
    if (!this.configured) {
      this.logger.warn(
        'Threads OAuth tidak dikonfigurasi (THREADS_APP_ID/SECRET/REDIRECT_URI kosong) — Threads connect nonaktif',
      );
      return;
    }
    this.registry.register(this);
  }

  // --- SocialOAuthProvider impl ------------------------------------------

  buildAuthorizationUrl(input: BuildAuthorizationUrlInput): string {
    const params = new URLSearchParams({
      client_id: this.appId,
      redirect_uri: this.redirectUri,
      state: input.state,
      scope: this.scopes.join(','),
      response_type: 'code',
    });
    return `${THREADS_AUTH_HOST}/oauth/authorize?${params.toString()}`;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<NormalizedToken> {
    // 1. Short-lived access token.
    const short = await this.postToken(
      `${THREADS_GRAPH_HOST}/oauth/access_token`,
      {
        client_id: this.appId,
        client_secret: this.appSecret,
        grant_type: 'authorization_code',
        redirect_uri: this.redirectUri,
        code: input.code,
      },
      'exchange code',
    );

    // 2. Tukar ke long-lived (60 hari).
    const long = await this.getToken(
      `${THREADS_GRAPH_HOST}/access_token`,
      {
        grant_type: 'th_exchange_token',
        client_secret: this.appSecret,
        access_token: short.access_token,
      },
      'exchange long-lived',
    );

    const expiresAt =
      typeof long.expires_in === 'number' && long.expires_in > 0
        ? new Date(Date.now() + long.expires_in * 1000)
        : null;

    return {
      accessToken: long.access_token,
      // Threads long-lived token diperpanjang dengan grant_type=th_refresh_token
      // pada token yang masih berlaku; nilai "refresh_token" terpisah tidak ada.
      // Publisher yang bertanggung jawab memanggil refresh sebelum expiry.
      refreshToken: null,
      expiresAt,
      scope: null,
    };
  }

  // Perpanjang long-lived Threads token. Bisa dipanggil kapan saja sebelum
  // expire; mengembalikan token baru + expires_in 60 hari.
  async refresh(currentAccessToken: string): Promise<NormalizedToken | null> {
    const refreshed = await this.getToken(
      `${THREADS_GRAPH_HOST}/refresh_access_token`,
      {
        grant_type: 'th_refresh_token',
        access_token: currentAccessToken,
      },
      'refresh long-lived',
    );
    const expiresAt =
      typeof refreshed.expires_in === 'number' && refreshed.expires_in > 0
        ? new Date(Date.now() + refreshed.expires_in * 1000)
        : null;
    return {
      accessToken: refreshed.access_token,
      refreshToken: null,
      expiresAt,
      scope: null,
    };
  }

  async healthCheck(accessToken: string): Promise<TokenHealth> {
    try {
      await this.request<ThreadsMeResponse>(
        `${THREADS_GRAPH_HOST}/me`,
        { fields: 'id', access_token: accessToken },
        'health check',
      );
      return { healthy: true };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        return { healthy: false, reason: error.message };
      }
      return { healthy: false, reason: (error as Error).message };
    }
  }

  async listAvailableAccounts(
    token: NormalizedToken,
    platform: Platform,
  ): Promise<AvailableAccount[]> {
    if (platform !== Platform.THREADS) {
      throw new InternalServerErrorException(
        `Platform ${platform} tidak ditangani ThreadsOAuthProvider`,
      );
    }

    const me = await this.request<ThreadsMeResponse>(
      `${THREADS_GRAPH_HOST}/me`,
      {
        fields: 'id,username,name',
        access_token: token.accessToken,
      },
      'fetch me',
    );

    const label = me.username ? `@${me.username}` : (me.name ?? me.id);
    return [
      {
        platform,
        accountId: me.id,
        accountName: label,
        accessToken: token.accessToken,
        expiresAt: token.expiresAt,
      },
    ];
  }

  // --- Internals ---------------------------------------------------------

  private async postToken(
    url: string,
    params: Record<string, string>,
    operation: string,
  ): Promise<ThreadsTokenResponse> {
    try {
      const response = await axios.post<ThreadsTokenResponse>(
        url,
        new URLSearchParams(params).toString(),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 30_000,
          maxRedirects: 0,
        },
      );
      if (!response.data?.access_token) {
        throw new BadGatewayException(
          'Threads tidak mengembalikan access_token',
        );
      }
      return response.data;
    } catch (error) {
      this.translateAxiosError(error, operation);
    }
  }

  private async getToken(
    url: string,
    params: Record<string, string>,
    operation: string,
  ): Promise<ThreadsTokenResponse> {
    try {
      const response = await axios.get<ThreadsTokenResponse>(url, {
        params,
        timeout: 30_000,
        maxRedirects: 0,
      });
      if (!response.data?.access_token) {
        throw new BadGatewayException(
          'Threads tidak mengembalikan access_token',
        );
      }
      return response.data;
    } catch (error) {
      this.translateAxiosError(error, operation);
    }
  }

  private async request<T>(
    url: string,
    params: Record<string, string>,
    operation: string,
  ): Promise<T> {
    try {
      const response = await axios.get<T>(url, {
        params,
        timeout: 30_000,
        maxRedirects: 0,
      });
      return response.data;
    } catch (error) {
      this.translateAxiosError(error, operation);
    }
  }

  private translateAxiosError(error: unknown, operation: string): never {
    if (error instanceof BadGatewayException) throw error;
    if (axios.isAxiosError(error)) {
      const axiosError = error as AxiosError<ThreadsErrorEnvelope>;
      const status = axiosError.response?.status;
      const data = axiosError.response?.data;
      const message = data?.error?.message ?? data?.error_message ?? axiosError.message;
      this.logger.warn(
        `Threads API ${operation} gagal. status=${status ?? 'n/a'} message=${message}`,
      );
      if (status === 400 || status === 401 || status === 403) {
        throw new UnauthorizedException(
          `Authorization Threads ditolak${message ? `: ${message}` : ''}`,
        );
      }
      throw new BadGatewayException(
        `Threads API tidak merespons dengan benar saat ${operation}`,
      );
    }
    throw new InternalServerErrorException(
      `Kesalahan tak terduga saat ${operation} ke Threads`,
    );
  }
}
