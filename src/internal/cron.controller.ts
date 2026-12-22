import {
  Controller,
  Headers,
  Logger,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PostSchedulesSchedulerService } from '../post-schedules/post-schedules-scheduler.service.js';
import { TokenRefreshScheduler } from '../social-accounts/oauth/token-refresh.scheduler.js';
import { Public } from '../common/decorators/public.decorator.js';

// Endpoints internal yang di-trigger Vercel Cron Jobs (atau cron eksternal apa pun).
// Di-skip JWT guard via @Public(), tapi wajib kirim header x-cron-secret yang cocok
// dengan env CRON_SECRET. Vercel cron otomatis menambahkan header "Authorization:
// Bearer <CRON_SECRET>" juga — kita dukung dua-duanya biar fleksibel.
@Controller('internal/cron')
export class CronController {
  private readonly logger = new Logger(CronController.name);

  constructor(
    private readonly config: ConfigService,
    private readonly schedulesScheduler: PostSchedulesSchedulerService,
    private readonly tokenRefresh: TokenRefreshScheduler,
  ) {}

  @Public()
  @Post('tick-publish')
  async tickPublish(
    @Headers('x-cron-secret') xSecret: string | undefined,
    @Headers('authorization') auth: string | undefined,
  ): Promise<{ processed: number }> {
    this.authorize(xSecret, auth);
    const processed = await this.schedulesScheduler.runOnce();
    this.logger.log(`tick-publish selesai, processed=${processed}`);
    return { processed };
  }

  @Public()
  @Post('tick-refresh-tokens')
  async tickRefreshTokens(
    @Headers('x-cron-secret') xSecret: string | undefined,
    @Headers('authorization') auth: string | undefined,
  ): Promise<{ ok: true }> {
    this.authorize(xSecret, auth);
    await this.tokenRefresh.tickExternal();
    this.logger.log('tick-refresh-tokens selesai');
    return { ok: true };
  }

  private authorize(xSecret: string | undefined, auth: string | undefined): void {
    const expected = this.config.get<string>('CRON_SECRET');
    if (!expected) {
      throw new UnauthorizedException('CRON_SECRET belum di-set di env');
    }
    const bearer = auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7) : undefined;
    if (xSecret !== expected && bearer !== expected) {
      throw new UnauthorizedException('Secret cron tidak cocok');
    }
  }
}
