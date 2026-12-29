import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../../common/decorators/current-user.decorator.js';
import type { AppFeature } from './app-features.js';
import { FeatureFlagsService } from './feature-flags.service.js';

const FEATURE_KEY = 'requiredFeature';

// Berjalan setelah JwtAuthGuard (global), jadi req.user sudah terisi.
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly featureFlags: FeatureFlagsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.get<AppFeature | undefined>(FEATURE_KEY, context.getHandler());
    if (feature) {
      const user = context.switchToHttp().getRequest().user as AuthUser;
      await this.featureFlags.assertEnabled(feature, user.id);
    }
    return true;
  }
}

// Endpoint ditolak (403) saat admin mematikan fitur ini di Settings > System.
export const RequireFeature = (feature: AppFeature) =>
  applyDecorators(SetMetadata(FEATURE_KEY, feature), UseGuards(FeatureGuard));
