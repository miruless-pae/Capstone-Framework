import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { IsString, IsUUID, MinLength } from 'class-validator';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { Platform } from '../../common/enums.js';
import { oauthResultPage } from '../../common/utils/oauth-result-page.js';
import { SocialOAuthService } from './social-oauth.service.js';
import { SocialOAuthProviderRegistry } from './provider-registry.js';

export class ImportTokenDto {
  @IsUUID()
  brandId!: string;

  @IsString()
  @MinLength(20)
  accessToken!: string;
}

@Controller('social/oauth')
export class SocialOAuthController {
  private readonly logger = new Logger(SocialOAuthController.name);

  constructor(
    private readonly oauthService: SocialOAuthService,
    private readonly registry: SocialOAuthProviderRegistry,
  ) {}

  // Daftar platform yang sudah punya implementasi OAuth. FE pakai ini untuk
  // enable/disable tombol "Connect ...".
  @Get('providers')
  providers() {
    return { platforms: this.registry.supportedPlatforms() };
  }

  // Memulai alur OAuth: FE redirect user ke `url` yang dikembalikan.
  @Get(':platform/connect')
  connect(
    @CurrentUser() user: AuthUser,
    @Param('platform') platform: string,
    @Query('brandId', new ParseUUIDPipe()) brandId: string,
  ) {
    return this.oauthService.startConnect(this.parsePlatform(platform), brandId, user.id);
  }

  // Dipanggil provider (Meta/dsb.). Identitas user & brand diverifikasi lewat
  // state yang di-issue di /connect.
  @Public()
  @Get(':platform/callback')
  async callback(
    @Param('platform') platform: string,
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string | undefined,
    @Query('error_description') errorDescription: string | undefined,
    @Res() res: Response,
  ) {
    res.type('html');
    try {
      if (error) {
        throw new BadRequestException(
          `Authorization ditolak: ${errorDescription ?? error}`,
        );
      }
      if (!code || !state) {
        throw new BadRequestException('Parameter callback tidak lengkap');
      }
      await this.oauthService.handleCallback(this.parsePlatform(platform), code, state);
      res.send(oauthResultPage(true, 'Akun sosialmu sudah tersambung ke VIBR.'));
    } catch (failure) {
      const known = failure instanceof HttpException;
      if (!known) this.logger.error('Callback OAuth sosial gagal', failure as Error);
      res
        .status(known ? failure.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR)
        .send(
          oauthResultPage(false, known ? failure.message : 'Terjadi kesalahan di server. Coba lagi.'),
        );
    }
  }

  // Admin/dev fallback: import akun dari User Access Token yang dibuat manual
  // di Meta Graph API Explorer. Dipakai saat OAuth dialog di production tidak
  // kasih pilihan Page/IG (mis. karena scope instagram_basic belum di-approve
  // App Review oleh Meta — standar untuk app Dev mode).
  //
  // Body: { brandId: "...", accessToken: "EAAhv..." }
  @Post(':platform/import-token')
  importToken(
    @CurrentUser() user: AuthUser,
    @Param('platform') platform: string,
    @Body() dto: ImportTokenDto,
  ) {
    return this.oauthService.importFromUserToken(
      this.parsePlatform(platform),
      dto.brandId,
      user.id,
      dto.accessToken,
    );
  }

  private parsePlatform(value: string): Platform {
    const known = Object.values(Platform) as string[];
    if (!known.includes(value)) {
      throw new BadRequestException(`Platform "${value}" tidak dikenal`);
    }
    return value as Platform;
  }
}
