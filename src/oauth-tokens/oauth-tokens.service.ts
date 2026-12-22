import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { OauthToken } from './entities/oauth-token.entity.js';
import { OAuthProvider } from '../common/enums.js';
import { TokenEncryption } from '../common/utils/token-encryption.js';

export interface TokenInput {
  accessToken: string;
  refreshToken?: string | null;
  expiredAt?: Date | null;
}

export interface DecryptedToken {
  accessToken: string;
  refreshToken: string | null;
  expiredAt: Date | null;
}

// Satu-satunya tempat yang membaca/menulis token. Modul lain tidak menyentuh tabel oauth_tokens.
@Injectable()
export class OauthTokensService {
  private readonly logger = new Logger(OauthTokensService.name);

  constructor(
    @InjectRepository(OauthToken)
    private readonly tokenRepository: Repository<OauthToken>,
  ) {}

  async upsert(
    provider: OAuthProvider,
    ownerId: string,
    input: TokenInput,
    manager?: EntityManager,
  ): Promise<void> {
    const repository = manager ? manager.getRepository(OauthToken) : this.tokenRepository;
    const values = {
      accessToken: TokenEncryption.encrypt(input.accessToken),
      refreshToken: input.refreshToken ? TokenEncryption.encrypt(input.refreshToken) : null,
      expiredAt: input.expiredAt ?? null,
    };
    const existing = await repository.findOne({ where: { provider, ownerId } });
    if (existing) {
      await repository.update(existing.id, values);
    } else {
      await repository.save(repository.create({ provider, ownerId, ...values }));
    }
  }

  async getDecrypted(provider: OAuthProvider, ownerId: string): Promise<DecryptedToken | null> {
    const row = await this.tokenRepository
      .createQueryBuilder('token')
      .addSelect(['token.accessToken', 'token.refreshToken'])
      .where('token.provider = :provider AND token.ownerId = :ownerId', { provider, ownerId })
      .getOne();
    if (!row) return null;
    try {
      return {
        accessToken: TokenEncryption.decrypt(row.accessToken),
        refreshToken: row.refreshToken ? TokenEncryption.decrypt(row.refreshToken) : null,
        expiredAt: row.expiredAt,
      };
    } catch (error) {
      this.logger.error(
        `Gagal decrypt oauth_token (provider=${provider}, ownerId=${ownerId})`,
        error as Error,
      );
      throw new InternalServerErrorException('Gagal membaca token OAuth');
    }
  }

  async remove(provider: OAuthProvider, ownerId: string, manager?: EntityManager): Promise<void> {
    const repository = manager ? manager.getRepository(OauthToken) : this.tokenRepository;
    await repository.softDelete({ provider, ownerId });
  }
}
