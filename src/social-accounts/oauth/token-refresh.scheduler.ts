import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TokenRefreshService } from './token-refresh.service.js';

// Jalankan TokenRefreshService.runOnce() secara periodik. Default: setiap 24
// jam, boleh diubah lewat SOCIAL_TOKEN_REFRESH_INTERVAL_MS (minimum 60 detik
// supaya tidak nge-spam provider waktu misconfig).
//
// Untuk production dengan >1 instance, pola ini aman karena service-nya
// idempotent dan backend provider sendiri rate-limited; tapi kalau mau rapi
// pertimbangkan pindah ke leader-election atau tabel lock tersendiri.
@Injectable()
export class TokenRefreshScheduler
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(TokenRefreshScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly service: TokenRefreshService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get<boolean>('SOCIAL_TOKEN_REFRESH_ENABLED')) {
      this.logger.log(
        'Token refresh scheduler nonaktif (SOCIAL_TOKEN_REFRESH_ENABLED=false).',
      );
      return;
    }
    const interval = Math.max(
      60_000,
      this.config.get<number>('SOCIAL_TOKEN_REFRESH_INTERVAL_MS') ?? 24 * 60 * 60 * 1000,
    );
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
    // Juga jalan satu kali di boot supaya tidak menunggu interval pertama.
    void this.tick();
    this.logger.log(`Token refresh scheduler aktif, interval ${interval} ms.`);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  // Dipakai dari HTTP (Vercel Cron) selain dari setInterval di atas.
  async tickExternal(): Promise<void> {
    return this.tick();
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.service.runOnce();
    } catch (error) {
      this.logger.error(
        `Token refresh tick gagal: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }
}
