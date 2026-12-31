import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import Joi from 'joi';
import { AppController } from './app.controller.js';
import { SimpleLoggerMiddleware } from './middlewares/simple-logger/simple-logger.middleware.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { BrandsModule } from './brands/brands.module.js';
import { SocialAccountsModule } from './social-accounts/social-accounts.module.js';
import { CanvaAccountsModule } from './canva-accounts/canva-accounts.module.js';
import { MediaModule } from './media/media.module.js';
import { CaptionsModule } from './captions/captions.module.js';
import { AiJobsModule } from './ai-jobs/ai-jobs.module.js';
import { PostSchedulesModule } from './post-schedules/post-schedules.module.js';
import { PublishedPostsModule } from './published-posts/published-posts.module.js';
import { InsightsModule } from './insights/insights.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ActivityLogsModule } from './activity-logs/activity-logs.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { AiModelsModule } from './admin/ai-models/ai-models.module.js';
import { PlatformCredentialsModule } from './admin/platform-credentials/platform-credentials.module.js';
import { ContentRulesModule } from './admin/content-rules/content-rules.module.js';
import { AlertRulesModule } from './admin/alert-rules/alert-rules.module.js';
import { FeatureFlagsModule } from './admin/feature-flags/feature-flags.module.js';
import { SystemSettingsModule } from './admin/system-settings/system-settings.module.js';
import { MonitoringModule } from './admin/monitoring/monitoring.module.js';
import { CanvaModule } from './canva/canva.module.js';
import { GeminiModule } from './gemini/gemini.module.js';
import { ChatModule } from './chat/chat.module.js';
import { GeneratorModule } from './generator/generator.module.js';
import { StorageModule } from './storage/storage.module.js';
import { InternalModule } from './internal/internal.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        PORT: Joi.number().default(3000),
        NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
        // Supabase pooler: pakai DATABASE_URL (prioritas). Lokal/docker: pakai DB_* individual.
        // DATABASE_URL = transaction mode (port 6543) untuk runtime.
        // DIRECT_URL = session mode (port 5432) untuk bootstrap/migration (tidak dibaca di runtime).
        DATABASE_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).allow('').optional(),
        DIRECT_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).allow('').optional(),
        DB_HOST: Joi.string().when('DATABASE_URL', {
          is: Joi.exist().not(''),
          then: Joi.optional(),
          otherwise: Joi.required(),
        }),
        DB_PORT: Joi.number().default(5432),
        DB_USER: Joi.string().when('DATABASE_URL', {
          is: Joi.exist().not(''),
          then: Joi.optional(),
          otherwise: Joi.required(),
        }),
        DB_PASSWORD: Joi.string().when('DATABASE_URL', {
          is: Joi.exist().not(''),
          then: Joi.optional(),
          otherwise: Joi.required(),
        }),
        DB_DATABASE: Joi.string().when('DATABASE_URL', {
          is: Joi.exist().not(''),
          then: Joi.optional(),
          otherwise: Joi.required(),
        }),
        DB_SSL: Joi.boolean().optional(),
        DB_POOL_MAX: Joi.number().optional(),
        JWT_SECRET: Joi.string().min(32).required(),
        JWT_EXPIRES_IN: Joi.string().default('7d'),
        // Web Client ID Google (audience untuk verifikasi ID token); kosong = login Google nonaktif
        GOOGLE_CLIENT_ID: Joi.string().allow('').optional(),
        // basis URL publik object storage; URL media = STORAGE_BASE_URL + storage_key
        STORAGE_BASE_URL: Joi.string().uri().default('http://localhost:3000/files'),
        // job yang mem-publish post terjadwal yang sudah jatuh tempo
        SCHEDULER_ENABLED: Joi.boolean().default(true),
        SCHEDULER_INTERVAL_MS: Joi.number().min(1000).default(30000),
        SCHEDULER_BATCH_SIZE: Joi.number().min(1).max(200).default(20),
        // Canva OAuth + MCP (fitur generator AI). Kosong = fitur generator nonaktif saat runtime.
        CANVA_CLIENT_ID: Joi.string().allow('').optional(),
        CANVA_CLIENT_SECRET: Joi.string().allow('').optional(),
        CANVA_REDIRECT_URI: Joi.string().uri().allow('').optional(),
        CANVA_MCP_URL: Joi.string().uri().default('https://api.canva.com/connect/v1/mcp'),
        // AES-256-GCM 32-byte key untuk enkripsi Canva token + continuation token. 64 hex chars.
        // Juga dipakai untuk enkripsi oauth_tokens (Meta/Threads) — WAJIB di-set kalau pakai social OAuth.
        TOKEN_ENCRYPTION_KEY: Joi.string().pattern(/^[0-9a-fA-F]{64}$/).allow('').optional(),
        // 9router (caption + prompt → DesignSpec). URL/model kosong = fitur AI nonaktif.
        NINEROUTER_BASE_URL: Joi.string().uri().allow('').optional(),
        NINEROUTER_API_KEY: Joi.string().allow('').optional(),
        NINEROUTER_MODEL: Joi.string().allow('').optional(),
        // Model gambar (Buat Gambar + Hapus BG). Kosong = kedua fitur itu nonaktif.
        NINEROUTER_IMAGE_MODEL: Joi.string().allow('').optional(),
        // Cloudflare Worker untuk Buat Gambar. Kosong = memakai NINEROUTER_IMAGE_MODEL.
        CLOUDFLARE_WORKER_URL: Joi.string().uri().allow('').optional(),
        CLOUDFLARE_WORKER_SECRET: Joi.string().allow('').optional(),
        // vibr-ai-agent (chatbot). Kosong = chatbot nonaktif.
        VIBR_AI_BASE_URL: Joi.string().uri().allow('').optional(),
        VIBR_AI_INTERNAL_API_KEY: Joi.string().allow('').optional(),
        FRONTEND_URL: Joi.string().uri().default('http://localhost:5173'),

        // Storage S3-compatible (Supabase/R2/MinIO) untuk media upload
        STORAGE_DRIVER: Joi.string().valid('s3').default('s3'),
        S3_ENDPOINT: Joi.string().uri().allow('').optional(),
        S3_REGION: Joi.string().default('auto'),
        S3_BUCKET: Joi.string().allow('').optional(),
        S3_ACCESS_KEY_ID: Joi.string().allow('').optional(),
        S3_SECRET_ACCESS_KEY: Joi.string().allow('').optional(),
        S3_FORCE_PATH_STYLE: Joi.boolean().default(false),

        // Meta OAuth (Facebook Page + Instagram Business) — satu app untuk 2 platform
        META_APP_ID: Joi.string().allow('').optional(),
        META_APP_SECRET: Joi.string().allow('').optional(),
        META_REDIRECT_URI: Joi.string().uri().allow('').optional(),
        META_GRAPH_VERSION: Joi.string().default('v21.0'),
        // Config ID dari Facebook Login for Business (opsional; untuk scope pages_manage_posts tanpa App Review)
        META_LOGIN_CONFIG_ID: Joi.string().allow('').optional(),

        // Threads OAuth (app terpisah di Meta Developer)
        THREADS_APP_ID: Joi.string().allow('').optional(),
        THREADS_APP_SECRET: Joi.string().allow('').optional(),
        THREADS_REDIRECT_URI: Joi.string().uri().allow('').optional(),
        // Izin tambahan, dipisah koma (lihat threads.provider.ts)
        THREADS_EXTRA_SCOPES: Joi.string().allow('').optional(),

        // Seberapa sering statistik dan komentar ditarik dari platform (default 6 jam)
        INSIGHTS_SYNC_INTERVAL_MS: Joi.number().min(600000).default(21600000),

        // Switch publisher real vs mock
        USE_MOCK_PUBLISHER: Joi.boolean().default(false),

        // Token refresh scheduler untuk social OAuth
        SOCIAL_TOKEN_REFRESH_ENABLED: Joi.boolean().default(true),
        SOCIAL_TOKEN_REFRESH_INTERVAL_MS: Joi.number().min(60000).default(86400000),

        // Secret untuk auth endpoint /internal/cron/* (Vercel Cron Jobs)
        // Vercel kirim "Authorization: Bearer <CRON_SECRET>" otomatis.
        CRON_SECRET: Joi.string().min(16).allow('').optional(),

        // Firebase Cloud Messaging (FCM HTTP v1) untuk push notification saat aplikasi ditutup.
        // Kosong = push FCM nonaktif (notifikasi in-app / polling tetap jalan).
        FIREBASE_PROJECT_ID: Joi.string().allow('').optional(),
        FIREBASE_CLIENT_EMAIL: Joi.string().allow('').optional(),
        FIREBASE_PRIVATE_KEY: Joi.string().allow('').optional(),
      }),
    }),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const isProd = configService.get<string>('NODE_ENV') === 'production';
        const databaseUrl = configService.get<string>('DATABASE_URL');
        const useSsl = configService.get<boolean>('DB_SSL') ?? isProd;

        // Di serverless (Vercel), setiap lambda hanya boleh pegang 1 koneksi
        // supaya tidak ngabisin pool PgBouncer Supabase. Di VM biasa default
        // TypeORM/node-postgres aman.
        const serverlessPool = isProd
          ? {
              max: Number(configService.get<string>('DB_POOL_MAX') ?? 1),
              connectionTimeoutMillis: 5000,
              idleTimeoutMillis: 10_000,
            }
          : undefined;

        // DATABASE_URL (Supabase pooler format) diprioritaskan kalau ada,
        // jatuh balik ke DB_HOST/PORT/USER/PASSWORD/DATABASE.
        const base = databaseUrl
          ? { url: databaseUrl }
          : {
              host: configService.get<string>('DB_HOST'),
              port: configService.get<number>('DB_PORT'),
              username: configService.get<string>('DB_USER'),
              password: configService.get<string>('DB_PASSWORD'),
              database: configService.get<string>('DB_DATABASE'),
            };

        return {
          type: 'postgres' as const,
          ...base,
          autoLoadEntities: true,
          // Hanya untuk development: tabel dibuat/diubah otomatis dari entity.
          // Di production gunakan migration, jangan synchronize.
          synchronize: configService.get<string>('NODE_ENV') === 'development',
          // Supabase/managed Postgres butuh SSL. rejectUnauthorized=false karena
          // Supabase pakai self-signed root yang tidak selalu ada di truststore lambda.
          ssl: useSsl ? { rejectUnauthorized: false } : false,
          extra: serverlessPool,
        };
      },
    }),

    AuthModule,
    UsersModule,
    BrandsModule,
    SocialAccountsModule,
    CanvaAccountsModule,
    MediaModule,
    CaptionsModule,
    AiJobsModule,
    PostSchedulesModule,
    PublishedPostsModule,
    InsightsModule,
    CommentsModule,
    NotificationsModule,
    ActivityLogsModule,
    DashboardModule,
    AiModelsModule,
    PlatformCredentialsModule,
    ContentRulesModule,
    AlertRulesModule,
    FeatureFlagsModule,
    SystemSettingsModule,
    MonitoringModule,
    CanvaModule,
    GeminiModule,
    ChatModule,
    GeneratorModule,
    StorageModule,
    InternalModule,
  ],
  controllers: [AppController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SimpleLoggerMiddleware).forRoutes('*');
  }
}
