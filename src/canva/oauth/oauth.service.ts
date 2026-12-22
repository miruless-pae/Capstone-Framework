import {
  BadGatewayException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import { createHash, randomBytes } from 'crypto';
import { DataSource, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import { TokenEncryption } from '../../common/utils/token-encryption.js';
import { CanvaConnection } from '../entities/canva-connection.entity.js';
import { OAuthState } from '../../oauth-tokens/entities/oauth-state.entity.js';

interface CanvaTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope?: string;
}

@Injectable()
export class CanvaOAuthService {
  private readonly logger = new Logger(CanvaOAuthService.name);
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly redirectUri: string;
  private readonly authorizeUrl = 'https://www.canva.com/api/oauth/authorize';
  private readonly tokenUrl = 'https://api.canva.com/auth/v1/oauth/token';
  private readonly mcpResource = 'https://api.canva.com/connect/v1/mcp';

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    @InjectRepository(OAuthState)
    private readonly stateRepository: Repository<OAuthState>,
    @InjectRepository(CanvaConnection)
    private readonly connectionRepository: Repository<CanvaConnection>,
  ) {
    this.clientId = config.getOrThrow<string>('CANVA_CLIENT_ID');
    this.clientSecret = config.getOrThrow<string>('CANVA_CLIENT_SECRET');
    this.redirectUri = config.getOrThrow<string>('CANVA_REDIRECT_URI');
  }

  private generatePKCE(): { verifier: string; challenge: string } {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return { verifier, challenge };
  }

  private validateTokenResponse(token: CanvaTokenResponse): CanvaTokenResponse {
    if (
      !token ||
      typeof token.access_token !== 'string' ||
      !token.access_token.trim() ||
      typeof token.expires_in !== 'number' ||
      !Number.isFinite(token.expires_in) ||
      token.expires_in <= 0 ||
      typeof token.token_type !== 'string' ||
      token.token_type.toLowerCase() !== 'bearer'
    ) {
      throw new BadGatewayException('Token response Canva tidak valid');
    }
    if (
      token.refresh_token !== undefined &&
      (typeof token.refresh_token !== 'string' || !token.refresh_token.trim())
    ) {
      throw new BadGatewayException('Refresh token dari Canva tidak valid');
    }
    return token;
  }

  async createAuthorizationUrl(userId: string): Promise<{ url: string }> {
    const state = randomBytes(32).toString('hex');
    const { verifier, challenge } = this.generatePKCE();

    // Bersihkan state kedaluwarsa.
    await this.stateRepository.delete({ expiresAt: LessThanOrEqual(new Date()) });
    await this.stateRepository.save(
      this.stateRepository.create({
        state,
        provider: 'canva',
        verifier,
        userId,
        brandId: null,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      }),
    );

    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      redirect_uri: this.redirectUri,
      scope: [
        'profile:read',
        'design:meta:read',
        'design:content:read',
        'design:content:write',
      ].join(' '),
      resource: this.mcpResource,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });

    return { url: `${this.authorizeUrl}?${params.toString()}` };
  }

  private async requestToken(data: Record<string, string>): Promise<CanvaTokenResponse> {
    const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    try {
      const response = await axios.post<CanvaTokenResponse>(
        this.tokenUrl,
        new URLSearchParams(data).toString(),
        {
          headers: {
            Authorization: `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          timeout: 30000,
          maxRedirects: 0,
        },
      );
      return this.validateTokenResponse(response.data);
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      if (axios.isAxiosError(error)) {
        this.logger.warn(
          `Canva token endpoint failed. HTTP status: ${error.response?.status ?? 'unavailable'}`,
        );
      }
      throw error;
    }
  }

  async exchangeToken(code: string, state: string) {
    if (
      typeof code !== 'string' ||
      typeof state !== 'string' ||
      !code.trim() ||
      !state.trim() ||
      code.length > 4096 ||
      state.length !== 64 ||
      !/^[a-f0-9]{64}$/i.test(state)
    ) {
      throw new UnauthorizedException('Parameter callback OAuth tidak valid');
    }

    const session = await this.stateRepository.findOne({
      where: { state, provider: 'canva' },
    });
    if (!session || !session.userId) {
      throw new UnauthorizedException('OAuth state tidak valid');
    }

    const now = new Date();
    // Atomic state consumption.
    const consumed = await this.stateRepository.delete({
      state,
      provider: 'canva',
      userId: session.userId,
      expiresAt: MoreThan(now),
    });
    if (consumed.affected !== 1) {
      throw new UnauthorizedException('OAuth state kedaluwarsa atau sudah dipakai');
    }

    let token: CanvaTokenResponse;
    try {
      token = await this.requestToken({
        grant_type: 'authorization_code',
        code,
        code_verifier: session.verifier!,
        redirect_uri: this.redirectUri,
        resource: this.mcpResource,
      });
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 400 || status === 401) {
          throw new UnauthorizedException('Authorization code Canva kedaluwarsa');
        }
        throw new BadGatewayException('Gagal exchange authorization code dengan Canva');
      }
      if (error instanceof BadGatewayException || error instanceof UnauthorizedException) {
        throw error;
      }
      throw new InternalServerErrorException('Authorization Canva gagal');
    }

    const encryptedAccessToken = TokenEncryption.encrypt(token.access_token);
    const encryptedRefreshToken = token.refresh_token
      ? TokenEncryption.encrypt(token.refresh_token)
      : null;
    const expiresAt = new Date(Date.now() + token.expires_in * 1000);

    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CanvaConnection);
      const existing = await repo.findOne({ where: { userId: session.userId as string } });
      if (existing) {
        await repo.update(existing.id, {
          accessTokenEncrypted: encryptedAccessToken,
          refreshTokenEncrypted: encryptedRefreshToken,
          expiresAt,
          scope: token.scope ?? null,
        });
      } else {
        await repo.save(
          repo.create({
            userId: session.userId as string,
            accessTokenEncrypted: encryptedAccessToken,
            refreshTokenEncrypted: encryptedRefreshToken,
            expiresAt,
            scope: token.scope ?? null,
          }),
        );
      }
    });

    return {
      message: 'Akun Canva berhasil dihubungkan',
      expiresIn: token.expires_in,
      scope: token.scope,
    };
  }

  // Dipakai service lain (MCP) untuk ambil access token aktif.
  async getAccessToken(userId: string): Promise<string> {
    const connection = await this.connectionRepository
      .createQueryBuilder('c')
      .addSelect(['c.accessTokenEncrypted', 'c.refreshTokenEncrypted'])
      .where('c.user_id = :userId', { userId })
      .getOne();

    if (!connection) {
      throw new UnauthorizedException('Akun Canva belum dihubungkan');
    }

    // Refresh 60 detik sebelum expire.
    if (connection.expiresAt.getTime() <= Date.now() + 60_000) {
      return this.refreshAccessToken(userId);
    }

    try {
      return TokenEncryption.decrypt(connection.accessTokenEncrypted);
    } catch {
      this.logger.error(`Gagal decrypt token Canva untuk user ${userId}`);
      throw new InternalServerErrorException('Gagal membaca koneksi Canva');
    }
  }

  private async refreshAccessToken(userId: string): Promise<string> {
    return this.dataSource.transaction(async (manager) => {
      // Row-level lock supaya refresh untuk user yang sama di-serialisasi.
      await manager.query(
        `SELECT id FROM canva_connections WHERE user_id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [userId],
      );

      const repo = manager.getRepository(CanvaConnection);
      const connection = await repo
        .createQueryBuilder('c')
        .addSelect(['c.accessTokenEncrypted', 'c.refreshTokenEncrypted'])
        .where('c.user_id = :userId', { userId })
        .getOne();

      if (!connection) {
        throw new UnauthorizedException('Akun Canva belum dihubungkan');
      }

      // Mungkin request lain sudah refresh.
      if (connection.expiresAt.getTime() > Date.now() + 60_000) {
        return TokenEncryption.decrypt(connection.accessTokenEncrypted);
      }

      if (!connection.refreshTokenEncrypted) {
        throw new UnauthorizedException('Refresh token Canva tidak tersedia. Hubungkan ulang Canva.');
      }

      const refreshToken = TokenEncryption.decrypt(connection.refreshTokenEncrypted);

      let token: CanvaTokenResponse;
      try {
        token = await this.requestToken({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          resource: this.mcpResource,
        });
      } catch (error) {
        if (axios.isAxiosError(error)) {
          const status = error.response?.status;
          if (status === 400 || status === 401) {
            throw new UnauthorizedException('Refresh token Canva tidak valid. Hubungkan ulang Canva.');
          }
          throw new BadGatewayException('Gagal refresh token Canva');
        }
        throw error;
      }

      const encryptedAccessToken = TokenEncryption.encrypt(token.access_token);
      // Pertahankan refresh token lama jika Canva tidak memberikan yang baru.
      const encryptedRefreshToken = token.refresh_token
        ? TokenEncryption.encrypt(token.refresh_token)
        : connection.refreshTokenEncrypted;

      await repo.update(connection.id, {
        accessTokenEncrypted: encryptedAccessToken,
        refreshTokenEncrypted: encryptedRefreshToken,
        expiresAt: new Date(Date.now() + token.expires_in * 1000),
        scope: token.scope ?? connection.scope,
      });

      return token.access_token;
    });
  }

  async getConnectionStatus(userId: string) {
    const connection = await this.connectionRepository.findOne({
      where: { userId },
      select: { expiresAt: true, scope: true },
    });
    return {
      connected: !!connection,
      expiresAt: connection?.expiresAt ?? null,
      scope: connection?.scope ?? null,
    };
  }

  async disconnect(userId: string) {
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(OAuthState).delete({ userId, provider: 'canva' });
      await manager.getRepository(CanvaConnection).softDelete({ userId });
    });
    return { message: 'Koneksi Canva diputuskan' };
  }
}
