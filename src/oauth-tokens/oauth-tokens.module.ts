import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OauthToken } from './entities/oauth-token.entity.js';
import { OAuthState } from './entities/oauth-state.entity.js';
import { OauthTokensService } from './oauth-tokens.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([OauthToken, OAuthState])],
  providers: [OauthTokensService],
  exports: [OauthTokensService, TypeOrmModule],
})
export class OauthTokensModule {}
