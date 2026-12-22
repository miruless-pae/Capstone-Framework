import { Controller, Delete, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { SocialAccountsService } from './social-accounts.service.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';

// Connect dilakukan lewat alur OAuth server-side di SocialOAuthController
// (GET /social/oauth/:platform/connect → callback). Endpoint POST trust-the-client
// yang lama (menerima accessToken langsung dari FE) sudah dihapus.
@Controller()
export class SocialAccountsController {
  constructor(private readonly socialAccountsService: SocialAccountsService) {}

  @Get('brands/:brandId/social-accounts')
  findAll(@CurrentUser() user: AuthUser, @Param('brandId', ParseUUIDPipe) brandId: string) {
    return this.socialAccountsService.findAll(brandId, user.id);
  }

  @Delete('social-accounts/:id')
  disconnect(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.socialAccountsService.disconnect(id, user.id);
  }
}
