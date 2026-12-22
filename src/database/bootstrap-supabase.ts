// One-time bootstrap: bikin seluruh skema di Supabase (atau Postgres kosong
// apa pun) tanpa perlu nyalakan `synchronize` di app utama.
//
// Jalankan sekali setelah bikin project Supabase, sebelum deploy ke Vercel:
//   npm run build
//   DATABASE_URL="postgresql://..." node --env-file=.env dist/database/bootstrap-supabase.js
//
// Alur:
//   1. Buat DataSource dengan synchronize=true → TypeORM membuat semua tabel
//      dari entity.
//   2. Jalankan migration SQL 001 + 002 secara idempoten.
//   3. (Opsional) kalau USE_SEED=true, jalankan seed yang sama dengan `npm run seed`.
//
// Setelah skema jadi, deploy app ke Vercel dengan NODE_ENV=production dan
// synchronize OTOMATIS mati (dari app.module.ts). Perubahan skema berikutnya
// pakai migration SQL baru.
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity.js';
import { Brand } from '../brands/entities/brand.entity.js';
import { SocialAccount } from '../social-accounts/entities/social-account.entity.js';
import { CanvaAccount } from '../canva-accounts/entities/canva-account.entity.js';
import { OauthToken } from '../oauth-tokens/entities/oauth-token.entity.js';
import { OAuthState } from '../oauth-tokens/entities/oauth-state.entity.js';
import { MediaAsset } from '../media/entities/media-asset.entity.js';
import { Folder } from '../media/entities/folder.entity.js';
import { GeneratedCaption } from '../captions/entities/generated-caption.entity.js';
import { AiJob } from '../ai-jobs/entities/ai-job.entity.js';
import { PostSchedule } from '../post-schedules/entities/post-schedule.entity.js';
import { PostScheduleMedia } from '../post-schedules/entities/post-schedule-media.entity.js';
import { PublishedPost } from '../published-posts/entities/published-post.entity.js';
import { AnalyticsSnapshot } from '../insights/entities/analytics-snapshot.entity.js';
import { Comment } from '../comments/entities/comment.entity.js';
import { CommentLabel } from '../comments/entities/comment-label.entity.js';
import { CommentReply } from '../comments/entities/comment-reply.entity.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { ActivityLog } from '../activity-logs/entities/activity-log.entity.js';
import { AiModelEntity } from '../admin/ai-models/entities/ai-model.entity.js';
import { PlatformCredential } from '../admin/platform-credentials/entities/platform-credential.entity.js';
import { ContentRule } from '../admin/content-rules/entities/content-rule.entity.js';
import { AlertRule } from '../admin/alert-rules/entities/alert-rule.entity.js';
import { FeatureFlag } from '../admin/feature-flags/entities/feature-flag.entity.js';
import { SystemSetting } from '../admin/system-settings/entities/system-setting.entity.js';
import { CanvaConnection } from '../canva/entities/canva-connection.entity.js';

async function main(): Promise<void> {
  // Prioritas: DIRECT_URL (session mode port 5432) untuk DDL + synchronize.
  // Fallback ke DATABASE_URL hanya kalau DIRECT_URL belum di-set.
  // Pgbouncer transaction mode (port 6543) TIDAK mendukung prepared statements
  // yang dipakai TypeORM saat synchronize, jadi pakai session mode.
  const databaseUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DIRECT_URL atau DATABASE_URL harus di-set (format postgresql://...)');
  }
  if (databaseUrl.includes(':6543') || databaseUrl.includes('pgbouncer=true')) {
    console.warn(
      '[bootstrap] WARNING: URL ini kelihatan seperti pooler transaction mode (6543/pgbouncer). ' +
        'synchronize kemungkinan gagal. Pakai DIRECT_URL (port 5432) untuk bootstrap.',
    );
  }

  const dataSource = new DataSource({
    type: 'postgres',
    url: databaseUrl,
    ssl: { rejectUnauthorized: false },
    entities: [
      User, Brand, SocialAccount, CanvaAccount, OauthToken, OAuthState,
      MediaAsset, Folder, GeneratedCaption, AiJob, PostSchedule, PostScheduleMedia,
      PublishedPost, AnalyticsSnapshot, Comment, CommentLabel, CommentReply,
      Notification, ActivityLog, AiModelEntity, PlatformCredential, ContentRule,
      AlertRule, FeatureFlag, SystemSetting, CanvaConnection,
    ],
    synchronize: true,
    logging: ['error', 'warn'],
  });

  console.log('[bootstrap] connecting to', databaseUrl.replace(/:[^:@]+@/, ':***@'));
  await dataSource.initialize();
  console.log('[bootstrap] schema sync selesai (tabel dibuat dari entity)');

  // Jalankan migration SQL — idempoten jadi aman kalau sudah ada.
  const migrationsDir = join(process.cwd(), 'src', 'database', 'migrations');
  const migrations = ['001_admin_layer.sql', '002_social_oauth.sql'];
  for (const file of migrations) {
    const path = join(migrationsDir, file);
    console.log(`[bootstrap] running ${file}...`);
    const sql = readFileSync(path, 'utf-8');
    await dataSource.query(sql);
    console.log(`[bootstrap] ${file} OK`);
  }

  await dataSource.destroy();
  console.log('[bootstrap] selesai. Sekarang set synchronize off dan deploy.');
}

main().catch((error: unknown) => {
  console.error('[bootstrap] gagal:', error);
  process.exit(1);
});
