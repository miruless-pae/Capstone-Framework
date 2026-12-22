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

// ---- Response shapes dari Graph API ----------------------------------------

interface GraphTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
}

interface GraphErrorEnvelope {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    fbtrace_id?: string;
  };
}

interface GraphPage {
  id: string;
  name?: string;
  access_token?: string;
  instagram_business_account?: {
    id: string;
    username?: string;
  };
}

interface GraphPagesResponse {
  data?: GraphPage[];
}

// ---- Scopes minimal per platform -------------------------------------------
// Catatan: scope `pages_read_engagement` dan `pages_manage_posts` sudah
// dipindah Meta ke Facebook Login for Business flow saja (via config_id),
// nggak valid lagi via OAuth klasik dengan `scope=...`. Untuk publishing
// production, migrasikan ke FLfB; untuk testing/demo pakai MockPlatformPublisher.
// Scope yang masih valid via OAuth klasik untuk dev mode: list Pages & IG.

const FACEBOOK_SCOPES = [
  'pages_show_list',
  'business_management',
];

const INSTAGRAM_SCOPES = [
  'pages_show_list',
  'instagram_basic',
  'business_management',
];

// Provider OAuth untuk Facebook Page + Instagram Business Account. Kedua platform
// berbagi satu Meta App OAuth (app id/secret sama), tetapi scope dan daftar akun
// yang relevan berbeda. Threads TIDAK di sini — dia pakai app registration dan
// host API terpisah, lihat threads.provider.ts.
@Injectable()
export class MetaOAuthProvider implements SocialOAuthProvider, OnModuleInit {
  readonly key = 'meta';
  readonly supportedPlatforms = [Platform.FACEBOOK, Platform.INSTAGRAM] as const;
  readonly usesPkce = false;

  private readonly logger = new Logger(MetaOAuthProvider.name);
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly redirectUri: string;
  private readonly graphVersion: string;
  private readonly loginConfigId: string;
  private readonly configured: boolean;

  constructor(
    config: ConfigService,
    private readonly registry: SocialOAuthProviderRegistry,
  ) {
    this.appId = config.get<string>('META_APP_ID') ?? '';
    this.appSecret = config.get<string>('META_APP_SECRET') ?? '';
    this.redirectUri = config.get<string>('META_REDIRECT_URI') ?? '';
    this.graphVersion = config.get<string>('META_GRAPH_VERSION') ?? 'v21.0';
    // Jika di-set → gunakan Facebook Login for Business (FLfB) dengan
    // config_id. Scope ditentukan di dalam Configuration di Meta Developer,
    // bukan di URL. Diperlukan untuk dapat scope pages_manage_posts /
    // instagram_content_publish tanpa App Review.
    this.loginConfigId = config.get<string>('META_LOGIN_CONFIG_ID') ?? '';
    this.configured = !!(this.appId && this.appSecret && this.redirectUri);
  }

  onModuleInit(): void {
    if (!this.configured) {
      this.logger.warn(
        'Meta OAuth tidak dikonfigurasi (META_APP_ID/SECRET/REDIRECT_URI kosong) — Facebook & Instagram connect nonaktif',
      );
      return;
    }
    if (this.loginConfigId) {
      this.logger.log(
        `Meta OAuth aktif (FLfB config_id=${this.loginConfigId}) — Facebook + Instagram terdaftar`,
      );
    } else {
      this.logger.warn(
        'META_LOGIN_CONFIG_ID kosong — pakai OAuth klasik, scope terbatas (tidak bisa publish). Set config_id dari Facebook Login for Business untuk full access.',
      );
    }
    this.registry.register(this);
  }

  // --- SocialOAuthProvider impl ------------------------------------------

  buildAuthorizationUrl(input: BuildAuthorizationUrlInput): string {
    const params = new URLSearchParams({
      client_id: this.appId,
      redirect_uri: this.redirectUri,
      state: input.state,
      response_type: 'code',
    });

    if (this.loginConfigId) {
      // FLfB flow: scope ditentukan oleh Configuration, kirim config_id saja.
      params.set('config_id', this.loginConfigId);
    } else {
      // OAuth klasik: kirim scope list. Meta menolak banyak scope sensitif di
      // flow ini (pages_manage_posts, instagram_basic, dst.) — set
      // META_LOGIN_CONFIG_ID untuk dapat akses penuh via FLfB.
      params.set('scope', this.scopesFor(input.platform).join(','));
    }

    return `https://www.facebook.com/${this.graphVersion}/dialog/oauth?${params.toString()}`;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<NormalizedToken> {
    // 1. Short-lived user access token.
    const short = await this.request<GraphTokenResponse>(
      'GET',
      `/${this.graphVersion}/oauth/access_token`,
      {
        client_id: this.appId,
        client_secret: this.appSecret,
        redirect_uri: this.redirectUri,
        code: input.code,
      },
      'exchange code',
    );

    if (!short.access_token) {
      throw new BadGatewayException('Meta tidak mengembalikan access_token');
    }

    // 2. Tukar jadi long-lived user token (umur ~60 hari). Wajib supaya Page token
    // turunannya juga long-lived / effectively non-expiring.
    const long = await this.request<GraphTokenResponse>(
      'GET',
      `/${this.graphVersion}/oauth/access_token`,
      {
        grant_type: 'fb_exchange_token',
        client_id: this.appId,
        client_secret: this.appSecret,
        fb_exchange_token: short.access_token,
      },
      'exchange long-lived',
    );

    const expiresAt =
      typeof long.expires_in === 'number' && long.expires_in > 0
        ? new Date(Date.now() + long.expires_in * 1000)
        : null;

    return {
      accessToken: long.access_token,
      // Meta tidak memberi refresh token terpisah; perpanjangan dilakukan dengan
      // menukar long-lived user token sebelum habis (grant_type=fb_exchange_token
      // pada long-lived token). Perpanjangan ditangani publisher saat butuh.
      refreshToken: null,
      expiresAt,
      scope: null,
    };
  }

  // Meta tidak punya refresh flow untuk Page Access Tokens — token-nya
  // indefinite-lived selama user tidak cabut izin / ganti password / kehilangan
  // role. Verifikasi berkala lewat healthCheck lebih relevan daripada refresh.
  // (refresh() sengaja TIDAK diimplementasikan.)

  async healthCheck(accessToken: string): Promise<TokenHealth> {
    try {
      await this.request<{ id?: string }>(
        'GET',
        `/${this.graphVersion}/me`,
        { access_token: accessToken, fields: 'id' },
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
    const fields =
      platform === Platform.INSTAGRAM
        ? 'id,name,access_token,instagram_business_account{id,username}'
        : 'id,name,access_token';

    const response = await this.request<GraphPagesResponse>(
      'GET',
      `/${this.graphVersion}/me/accounts`,
      {
        access_token: token.accessToken,
        fields,
        limit: '100',
      },
      'list pages',
    );

    const pages = response.data ?? [];

    if (platform === Platform.FACEBOOK) {
      return pages
        .filter((p) => !!p.access_token)
        .map<AvailableAccount>((page) => ({
          platform,
          accountId: page.id,
          accountName: page.name ?? page.id,
          accessToken: page.access_token,
          // Page Access Token yang diturunkan dari long-lived user token tidak
          // berakhir, selama permission tidak dicabut. Simpan null.
          expiresAt: null,
        }));
    }

    // Instagram: hanya Page yang terhubung ke IG Business/Creator yang berguna.
    return pages
      .filter((p) => !!p.instagram_business_account && !!p.access_token)
      .map<AvailableAccount>((page) => {
        const ig = page.instagram_business_account!;
        const username = ig.username ? `@${ig.username}` : ig.id;
        return {
          platform,
          accountId: ig.id,
          accountName: username,
          // Publish ke IG Business dilakukan via Page Access Token milik Page
          // yang terhubung, jadi simpan token Page.
          accessToken: page.access_token,
          expiresAt: null,
        };
      });
  }

  // --- Internals ---------------------------------------------------------

  private scopesFor(platform: Platform): string[] {
    if (platform === Platform.FACEBOOK) return FACEBOOK_SCOPES;
    if (platform === Platform.INSTAGRAM) return INSTAGRAM_SCOPES;
    throw new InternalServerErrorException(
      `Platform ${platform} tidak ditangani MetaOAuthProvider`,
    );
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    params: Record<string, string>,
    operation: string,
  ): Promise<T> {
    try {
      const response = await axios.request<T>({
        method,
        url: `https://graph.facebook.com${path}`,
        params: method === 'GET' ? params : undefined,
        data: method === 'POST' ? new URLSearchParams(params).toString() : undefined,
        headers:
          method === 'POST'
            ? { 'Content-Type': 'application/x-www-form-urlencoded' }
            : undefined,
        timeout: 30_000,
        maxRedirects: 0,
      });
      return response.data;
    } catch (error) {
      this.translateAxiosError(error, operation);
    }
  }

  private translateAxiosError(error: unknown, operation: string): never {
    if (axios.isAxiosError(error)) {
      const axiosError = error as AxiosError<GraphErrorEnvelope>;
      const status = axiosError.response?.status;
      const metaMessage = axiosError.response?.data?.error?.message;
      this.logger.warn(
        `Meta Graph API ${operation} gagal. status=${status ?? 'n/a'} message=${metaMessage ?? axiosError.message}`,
      );
      if (status === 400 || status === 401 || status === 403) {
        throw new UnauthorizedException(
          `Authorization Meta ditolak${metaMessage ? `: ${metaMessage}` : ''}`,
        );
      }
      throw new BadGatewayException(
        `Meta Graph API tidak merespons dengan benar saat ${operation}`,
      );
    }
    throw new InternalServerErrorException(
      `Kesalahan tak terduga saat ${operation} ke Meta`,
    );
  }
}
