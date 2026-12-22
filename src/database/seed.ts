// Data demo untuk development, meniru isi layar di Figma (Zahira, @naya.design, dst).
// Jalankan: npm run build && npm run seed   (butuh database aktif dan file .env)
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity.js';
import { Brand } from '../brands/entities/brand.entity.js';
import { SocialAccount } from '../social-accounts/entities/social-account.entity.js';
import { CanvaAccount } from '../canva-accounts/entities/canva-account.entity.js';
import { OauthToken } from '../oauth-tokens/entities/oauth-token.entity.js';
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
import { hashPassword } from '../common/utils/password.js';
import {
  AiJobStatus,
  AiJobType,
  AlertChannel,
  CommentLabelType,
  ContentRuleAction,
  FeatureFlagState,
  MediaOrigin,
  OAuthProvider,
  Platform,
  PlatformCredentialEnv,
  PostScheduleStatus,
  PostType,
  RuleState,
  UserRole,
} from '../common/enums.js';
import { addDays, toDateString } from '../common/utils/date.js';

const DEMO_EMAIL = 'zahira@vibr.app';
const DEMO_PASSWORD = 'Password123'; // hanya untuk data demo lokal
const ADMIN_EMAIL = 'admin@vibr.app';
const ADMIN_PASSWORD = 'AdminPass123'; // GANTI segera setelah first login

// pseudo-random deterministik supaya angka demo selalu sama
function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

async function main() {
  // Prioritas: DIRECT_URL (session mode) → DATABASE_URL → DB_* individual.
  // Supabase/managed Postgres butuh SSL.
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  const useSsl = process.env.DB_SSL === 'true' || !!url;
  const dataSource = new DataSource({
    type: 'postgres',
    ...(url
      ? { url }
      : {
          host: process.env.DB_HOST,
          port: Number(process.env.DB_PORT ?? 5432),
          username: process.env.DB_USER,
          password: process.env.DB_PASSWORD,
          database: process.env.DB_DATABASE,
        }),
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    entities: [
      User, Brand, SocialAccount, CanvaAccount, OauthToken, MediaAsset, Folder, GeneratedCaption,
      AiJob, PostSchedule, PostScheduleMedia, PublishedPost, AnalyticsSnapshot, Comment,
      CommentLabel, CommentReply, Notification, ActivityLog,
      AiModelEntity, PlatformCredential, ContentRule, AlertRule, FeatureFlag, SystemSetting,
    ],
    synchronize: false,
  });
  await dataSource.initialize();

  // Admin diseed terpisah supaya aman di-rerun walau data demo sudah ada.
  await seedAdmin(dataSource);

  if (await dataSource.getRepository(User).existsBy({ email: DEMO_EMAIL })) {
    console.log(`Seed demo dilewati: ${DEMO_EMAIL} sudah ada.`);
    await dataSource.destroy();
    return;
  }

  await dataSource.transaction(async (m) => {
    const now = new Date();
    const random = rng(42);

    // ---- user, brand, akun ----
    const user = await m.save(
      m.create(User, {
        name: 'Zahira',
        email: DEMO_EMAIL,
        passwordHash: await hashPassword(DEMO_PASSWORD),
      }),
    );
    const brand = await m.save(
      m.create(Brand, {
        userId: user.id,
        name: 'Vibr Studio',
        description: 'Studio desain yang membantu brand kecil tampil segar di media sosial.',
        industry: 'Design',
        toneOfVoice: 'santai, ramah, sedikit humor',
        primaryColor: '#7C3AED',
        secondaryColor: '#34D399',
        createdBy: user.id,
        updatedBy: user.id,
      }),
    );
    const [instagram, facebook] = await m.save([
      m.create(SocialAccount, {
        brandId: brand.id, platform: Platform.INSTAGRAM, accountName: '@vibr.studio',
        accountId: 'demo_ig_1', createdBy: user.id, updatedBy: user.id,
      }),
      m.create(SocialAccount, {
        brandId: brand.id, platform: Platform.FACEBOOK, accountName: 'Vibr Studio',
        accountId: 'demo_fb_1', createdBy: user.id, updatedBy: user.id,
      }),
    ]);
    const canva = await m.save(m.create(CanvaAccount, { userId: user.id, canvaUserId: 'demo_canva_1' }));
    await m.save([
      m.create(OauthToken, {
        provider: OAuthProvider.INSTAGRAM, ownerId: instagram.id,
        accessToken: 'demo-instagram-access-token', expiredAt: addDays(now, 60),
      }),
      m.create(OauthToken, {
        provider: OAuthProvider.FACEBOOK, ownerId: facebook.id,
        accessToken: 'demo-facebook-access-token', expiredAt: addDays(now, 60),
      }),
      m.create(OauthToken, {
        provider: OAuthProvider.CANVA, ownerId: canva.id,
        accessToken: 'demo-canva-access-token', refreshToken: 'demo-canva-refresh-token',
        expiredAt: addDays(now, 1),
      }),
    ]);

    // ---- library media ----
    const folder = await m.save(
      m.create(Folder, { brandId: brand.id, name: 'Campaign Oktober', createdBy: user.id, updatedBy: user.id }),
    );
    const asset = await m.save(
      m.create(MediaAsset, {
        brandId: brand.id,
        folderId: folder.id,
        origin: MediaOrigin.IMAGE_AI,
        storageKey: 'seed/violet-orbits.png',
        filename: 'violet-orbits.png',
        mimeType: 'image/png',
        size: 240_000,
        width: 1024,
        height: 1024,
        createdBy: user.id,
        updatedBy: user.id,
      }),
    );
    await m.save(m.create(Brand, { ...brand, logoAssetId: asset.id }));
    await m.save(
      m.create(AiJob, {
        brandId: brand.id,
        jobType: AiJobType.GENERATE_IMAGE,
        model: 'flux-schnell',
        status: AiJobStatus.COMPLETED,
        inputJson: { prompt: 'Violet orbits with a mint spark', aspectRatio: '1:1' },
        outputJson: { mediaAssetId: asset.id },
        createdBy: user.id,
        updatedBy: user.id,
      }),
    );
    const caption = await m.save(
      m.create(GeneratedCaption, {
        brandId: brand.id,
        prompt: 'Caption untuk gambar violet orbits',
        caption: 'Violet orbits. A mint spark. ✦',
        hashtags: ['FreshIdeas', 'Design'],
        llmModel: 'demo-llm',
        createdBy: user.id,
        updatedBy: user.id,
      }),
    );

    // ---- jadwal hari ini (untuk "Today's schedule") ----
    for (const [offsetHours, account, title] of [
      [2, instagram, 'Violet orbits'],
      [5, facebook, 'Fresh ideas'],
    ] as const) {
      const schedule = await m.save(
        m.create(PostSchedule, {
          brandId: brand.id,
          socialAccountId: account.id,
          captionId: caption.id,
          title,
          postType: PostType.POST,
          status: PostScheduleStatus.SCHEDULED,
          scheduledAt: new Date(now.getTime() + offsetHours * 3600_000),
          createdBy: user.id,
          updatedBy: user.id,
        }),
      );
      await m.save(m.create(PostScheduleMedia, { scheduleId: schedule.id, mediaAssetId: asset.id, sortOrder: 0 }));
    }

    // ---- 20 posting yang sudah tayang + snapshot harian kumulatif (untuk Insights) ----
    const published: PublishedPost[] = [];
    const snapshots: AnalyticsSnapshot[] = [];
    for (let i = 1; i <= 20; i++) {
      const publishedAt = new Date(now.getTime() - i * 36 * 3600_000);
      const account = i % 2 === 0 ? instagram : facebook;
      const schedule = await m.save(
        m.create(PostSchedule, {
          brandId: brand.id,
          socialAccountId: account.id,
          captionId: caption.id,
          title: `Konten demo #${i}`,
          status: PostScheduleStatus.PUBLISHED,
          scheduledAt: publishedAt,
          publishedAt,
          createdBy: user.id,
          updatedBy: user.id,
        }),
      );
      await m.save(m.create(PostScheduleMedia, { scheduleId: schedule.id, mediaAssetId: asset.id, sortOrder: 0 }));
      const post = await m.save(
        m.create(PublishedPost, {
          scheduleId: schedule.id,
          platformPostId: `demo_${i}`,
          platformUrl: `https://example.com/demo/${i}`,
          publishedAt,
        }),
      );
      published.push(post);

      // angka akhir per posting, lalu dibagi ke snapshot harian (kumulatif, naik melandai)
      const finalReach = 800 + Math.floor(random() * 1200);
      const finalRate = 0.06 + random() * 0.06;
      const ageDays = Math.floor((now.getTime() - publishedAt.getTime()) / 86_400_000);
      for (let d = 0; d <= Math.min(ageDays, 7); d++) {
        const progress = 1 - Math.exp(-(d + 1) / 2);
        const reach = Math.round(finalReach * progress);
        const engagement = Math.round(reach * finalRate);
        const likes = Math.round(engagement * 0.7);
        const commentsCount = Math.round(engagement * 0.1);
        const shares = Math.round(engagement * 0.1);
        snapshots.push(
          m.create(AnalyticsSnapshot, {
            publishedPostId: post.id,
            snapshotDate: toDateString(addDays(publishedAt, d)),
            impressions: Math.round(reach * 1.3),
            reach,
            engagement,
            likes,
            comments: commentsCount,
            shares,
            saves: engagement - likes - commentsCount - shares,
            engagementRate: reach > 0 ? Math.round((engagement / reach) * 10000) / 100 : 0,
            avgReachPerPost: reach,
          }),
        );
      }
    }
    await m.save(snapshots, { chunk: 100 });

    // ---- komentar (sesuai layar Insights -> Comments) ----
    const target = published[0];
    const comment = (
      authorName: string,
      message: string,
      minutesAgo: number,
      resolved = false,
    ) =>
      m.create(Comment, {
        publishedPostId: target.id,
        platformCommentId: `c_${authorName}_${minutesAgo}`,
        authorName,
        message,
        commentedAt: new Date(now.getTime() - minutesAgo * 60_000),
        resolved,
      });
    const [question, complaint, compliment, unlabeled] = await m.save([
      comment('@naya.design', 'Could you share a carousel tutorial for this design?', 12),
      comment('@arif.studio', "The download link in your post isn't working for me.", 38),
      comment('@maya.creates', 'That mint spark is perfect. Such a beautiful composition!', 60, true),
      comment('@new.follower', 'Just found this page 👋', 5),
    ]);
    void unlabeled; // sengaja tanpa label: belum dianalisis AI
    await m.save([
      m.create(CommentLabel, { commentId: question.id, label: CommentLabelType.QUESTION, confidence: 0.94, modelName: 'demo-sentiment' }),
      m.create(CommentLabel, { commentId: complaint.id, label: CommentLabelType.NEGATIVE, confidence: 0.88, modelName: 'demo-sentiment' }),
      m.create(CommentLabel, { commentId: compliment.id, label: CommentLabelType.POSITIVE, confidence: 0.97, modelName: 'demo-sentiment' }),
    ]);
    await m.save(
      m.create(CommentReply, {
        commentId: compliment.id,
        replyText: 'Thank you! 💜',
        repliedAt: now,
        createdBy: user.id,
        updatedBy: user.id,
      }),
    );

    // ---- notifikasi & audit log ----
    await m.save([
      m.create(Notification, {
        userId: user.id,
        title: 'Posting berhasil tayang',
        message: '"Konten demo #1" sudah tayang di facebook.',
      }),
      m.create(Notification, {
        userId: user.id,
        title: 'Komentar baru perlu dibalas',
        message: '@naya.design bertanya tentang tutorial carousel.',
      }),
    ]);
    await m.save([
      m.create(ActivityLog, { userId: user.id, action: 'create', entity: 'brands', entityId: brand.id, metadata: { name: brand.name } }),
      m.create(ActivityLog, { userId: user.id, action: 'connect', entity: 'social_accounts', entityId: instagram.id, metadata: { platform: 'instagram' } }),
    ]);
  });

  console.log(`Seed selesai. Login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  await dataSource.destroy();
}

// Admin user pertama + beberapa baris contoh di setiap tabel admin. Idempoten: cek email dulu.
async function seedAdmin(dataSource: DataSource) {
  const userRepo = dataSource.getRepository(User);
  let admin = await userRepo.findOne({ where: { email: ADMIN_EMAIL } });
  if (admin) {
    console.log(`Admin sudah ada: ${ADMIN_EMAIL} (lewati seeding admin)`);
    return;
  }

  admin = await userRepo.save(
    userRepo.create({
      name: 'VIBR Admin',
      email: ADMIN_EMAIL,
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      role: UserRole.ADMIN,
    }),
  );
  const adminId = admin.id;

  await dataSource.getRepository(AiModelEntity).save([
    {
      modelId: 'sdxl', displayName: 'Stable Diffusion XL 1.0', provider: 'replicate',
      useCase: 'image_generation', costPer1k: '0.011', monthlyCapUsd: '500.00',
      isEnabled: true, isDefault: true, createdBy: adminId, updatedBy: adminId,
    },
    {
      modelId: 'flux-schnell', displayName: 'Flux Schnell', provider: 'replicate',
      useCase: 'image_generation', costPer1k: '0.003', monthlyCapUsd: '200.00',
      isEnabled: true, isDefault: false, createdBy: adminId, updatedBy: adminId,
    },
    {
      modelId: 'gpt-4', displayName: 'GPT-4', provider: 'openai',
      useCase: 'caption', costPer1k: '0.030', monthlyCapUsd: '300.00',
      isEnabled: true, isDefault: true, createdBy: adminId, updatedBy: adminId,
    },
    {
      modelId: 'claude-haiku', displayName: 'Claude Haiku 5', provider: 'anthropic',
      useCase: 'sentiment', costPer1k: '0.001', monthlyCapUsd: '100.00',
      isEnabled: true, isDefault: true, createdBy: adminId, updatedBy: adminId,
    },
  ]);

  await dataSource.getRepository(PlatformCredential).save([
    {
      platform: Platform.INSTAGRAM, environment: PlatformCredentialEnv.PRODUCTION,
      label: 'Instagram Graph API — prod', appId: 'ig_app_demo',
      secretRef: 'vault://platform/ig/prod', scopes: ['publish', 'insights'],
      isActive: true, createdBy: adminId, updatedBy: adminId,
    },
    {
      platform: Platform.FACEBOOK, environment: PlatformCredentialEnv.PRODUCTION,
      label: 'Facebook Pages — prod', appId: 'fb_app_demo',
      secretRef: 'vault://platform/fb/prod', scopes: ['pages_manage_posts'],
      isActive: true, createdBy: adminId, updatedBy: adminId,
    },
    {
      platform: Platform.THREADS, environment: PlatformCredentialEnv.SANDBOX,
      label: 'Threads API — sandbox', appId: 'th_app_demo',
      secretRef: 'vault://platform/th/sandbox', scopes: ['publish'],
      isActive: false, createdBy: adminId, updatedBy: adminId,
    },
  ]);

  await dataSource.getRepository(ContentRule).save([
    {
      name: 'Profanity filter', type: 'keyword',
      patterns: ['damn', 'hell', 'wtf'], action: ContentRuleAction.BLOCK,
      state: RuleState.ACTIVE, priority: 10,
      notes: 'Daftar awal — tambah sesuai kebijakan brand.',
      createdBy: adminId, updatedBy: adminId,
    },
    {
      name: 'Phone number leak', type: 'regex',
      patterns: ['\\+?\\d{9,}'], action: ContentRuleAction.REVIEW,
      state: RuleState.ACTIVE, priority: 50,
      createdBy: adminId, updatedBy: adminId,
    },
  ]);

  await dataSource.getRepository(AlertRule).save([
    {
      name: 'AI job gagal berulang', event: 'ai_job.failed',
      condition: 'retry_count >= 2', debounceMinutes: 5, priority: 'high',
      channel: AlertChannel.SLACK, target: '#ops-alerts',
      recipients: [adminId], state: RuleState.ACTIVE,
      createdBy: adminId, updatedBy: adminId,
    },
    {
      name: 'Token akan expired', event: 'token.expiring',
      condition: 'days_left <= 7', debounceMinutes: 1440, priority: 'medium',
      channel: AlertChannel.EMAIL, target: ADMIN_EMAIL,
      recipients: [adminId], state: RuleState.ACTIVE,
      createdBy: adminId, updatedBy: adminId,
    },
  ]);

  await dataSource.getRepository(FeatureFlag).save([
    {
      key: 'ai_video_generation', label: 'AI video generation',
      description: 'Short-form video generation via Runway Gen-3.',
      state: FeatureFlagState.PARTIAL, rolloutPercent: 10, badge: 'Beta',
      createdBy: adminId, updatedBy: adminId,
    },
    {
      key: 'threads_scheduling', label: 'Threads native scheduling',
      state: FeatureFlagState.ON, rolloutPercent: 100,
      createdBy: adminId, updatedBy: adminId,
    },
    {
      key: 'canva_import_v2', label: 'Canva import v2',
      description: 'Rebuilt Canva integration with real-time sync.',
      state: FeatureFlagState.PARTIAL, rolloutPercent: 20, badge: 'Beta',
      createdBy: adminId, updatedBy: adminId,
    },
  ]);

  await dataSource.getRepository(SystemSetting).save([
    {
      key: 'maintenance_mode',
      value: { enabled: false, message: null },
      description: 'Ketika enabled=true, user login diblok dan banner maintenance muncul.',
      createdBy: adminId, updatedBy: adminId,
    },
    {
      key: 'backup.schedule',
      value: { cron: '0 3 * * *', timezone: 'Asia/Jakarta', retainDays: 30 },
      description: 'Jadwal backup otomatis database + media.',
      createdBy: adminId, updatedBy: adminId,
    },
    {
      key: 'storage.quota_gb',
      value: 20,
      description: 'Kap storage total untuk semua brand sebelum alert dipicu.',
      createdBy: adminId, updatedBy: adminId,
    },
  ]);

  console.log(`Admin seeded: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD} (ganti password segera!)`);
}

await main();
