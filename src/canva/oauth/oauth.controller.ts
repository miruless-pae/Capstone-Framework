import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '../../common/decorators/current-user.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { oauthResultPage } from '../../common/utils/oauth-result-page.js';
import { CanvaOAuthService } from './oauth.service.js';

@Controller('canva/oauth')
export class CanvaOAuthController {
  private readonly logger = new Logger(CanvaOAuthController.name);

  constructor(private readonly oauthService: CanvaOAuthService) {}

  @Get('connect')
  connect(@CurrentUser() user: AuthUser) {
    return this.oauthService.createAuthorizationUrl(user.id);
  }

  // Callback dipanggil Canva — identitas user diverifikasi lewat state (PKCE).
  @Public()
  @Get('callback')
  async callback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ) {
    res.type('html');
    try {
      if (error) {
        throw new BadRequestException('Canva authorization ditolak atau gagal');
      }
      await this.oauthService.exchangeToken(code, state);
      res.send(oauthResultPage(true, 'Akun Canva-mu sudah tersambung ke VIBR.'));
    } catch (failure) {
      const known = failure instanceof HttpException;
      if (!known) this.logger.error('Callback OAuth Canva gagal', failure as Error);
      res
        .status(known ? failure.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR)
        .send(
          oauthResultPage(false, known ? failure.message : 'Terjadi kesalahan di server. Coba lagi.'),
        );
    }
  }

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.oauthService.getConnectionStatus(user.id);
  }

  @Delete('disconnect')
  disconnect(@CurrentUser() user: AuthUser) {
    return this.oauthService.disconnect(user.id);
  }
}
