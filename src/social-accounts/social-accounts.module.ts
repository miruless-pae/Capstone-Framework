import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SocialAccount } from './entities/social-account.entity.js';
import { BrandsModule } from '../brands/brands.module.js';
import { OauthTokensModule } from '../oauth-tokens/oauth-tokens.module.js';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module.js';
import { SocialAccountsController } from './social-accounts.controller.js';
import { SocialAccountsService } from './social-accounts.service.js';
import { SocialOAuthController } from './oauth/social-oauth.controller.js';
import { SocialOAuthService } from './oauth/social-oauth.service.js';
import { SocialOAuthProviderRegistry } from './oauth/provider-registry.js';
import { MetaOAuthProvider } from './oauth/providers/meta.provider.js';
import { ThreadsOAuthProvider } from './oauth/providers/threads.provider.js';
import { TokenRefreshService } from './oauth/token-refresh.service.js';
import { TokenRefreshScheduler } from './oauth/token-refresh.scheduler.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([SocialAccount]),
    BrandsModule,
    OauthTokensModule,
    ActivityLogsModule,
  ],
  controllers: [SocialAccountsController, SocialOAuthController],
  providers: [
    SocialAccountsService,
    SocialOAuthProviderRegistry,
    SocialOAuthService,
    MetaOAuthProvider,
    ThreadsOAuthProvider,
    TokenRefreshService,
    TokenRefreshScheduler,
  ],
  exports: [SocialAccountsService, TypeOrmModule, TokenRefreshScheduler],
})
export class SocialAccountsModule {}
