import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CanvaAssetService } from './assets/canva-asset.service.js';
import { CanvaController } from './canva.controller.js';
import { CanvaService } from './canva.service.js';
import { CanvaConnection } from './entities/canva-connection.entity.js';
import { OAuthState } from '../oauth-tokens/entities/oauth-state.entity.js';
import { CanvaMcpService } from './mcp/canva-mcp.service.js';
import { CanvaOAuthController } from './oauth/oauth.controller.js';
import { CanvaOAuthService } from './oauth/oauth.service.js';

// Modul Canva: OAuth (PKCE + enkripsi), MCP client, asset upload, dan service tingkat atas.
@Module({
  imports: [TypeOrmModule.forFeature([OAuthState, CanvaConnection])],
  controllers: [CanvaController, CanvaOAuthController],
  providers: [CanvaService, CanvaMcpService, CanvaOAuthService, CanvaAssetService],
  exports: [CanvaService, CanvaOAuthService, CanvaMcpService, CanvaAssetService],
})
export class CanvaModule {}
