import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { AiProvider } from '../ai/ai-provider.js';
import { BrandsService } from '../brands/brands.service.js';
import { CommentLabel } from '../comments/entities/comment-label.entity.js';
import { Comment } from '../comments/entities/comment.entity.js';
import { CommentLabelType, Platform, providerOf } from '../common/enums.js';
import { addDays, toDateString } from '../common/utils/date.js';
import { OauthTokensService } from '../oauth-tokens/oauth-tokens.service.js';
import {
  MEDIA_COMMENT,
  PlatformDataClient,
  PlatformDataError,
  PlatformIssue,
  PlatformPostRef,
  PostMetrics,
} from '../platform-data/platform-data.client.js';
import { PublishedPost } from '../published-posts/entities/published-post.entity.js';
import { AnalyticsSnapshot } from './entities/analytics-snapshot.entity.js';
import { engagementRate } from './insights.calc.js';

const LOOKBACK_DAYS = 90;
const MAX_POSTS = 60;
const CONCURRENCY = 5;
const CLASSIFY_BATCH = 30;
const MIN_GAP_MS = 5 * 60_000; // jangan menarik ulang data brand yang sama terlalu sering
const FIRST_RUN_DELAY_MS = 60_000;

export interface SyncIssue {
  platform: Platform;
  accountName: string;
  issue: PlatformIssue;
}

export interface SyncState {
  syncedAt: string | null;
  issues: SyncIssue[];
}

// Menarik statistik dan komentar dari Facebook/Instagram/Threads ke analytics_snapshots dan
// comments. Berjalan berkala, dan saat pengguna membuka layar Wawasan.
@Injectable()
export class InsightsSyncService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(InsightsSyncService.name);
  private readonly states = new Map<string, SyncState>();
  private readonly running = new Map<string, Promise<SyncState>>();
  private timers: NodeJS.Timeout[] = [];
  private ticking = false;

  constructor(
    @InjectRepository(PublishedPost)
    private readonly postRepository: Repository<PublishedPost>,
    @InjectRepository(AnalyticsSnapshot)
    private readonly snapshotRepository: Repository<AnalyticsSnapshot>,
    @InjectRepository(Comment)
    private readonly commentRepository: Repository<Comment>,
    @InjectRepository(CommentLabel)
    private readonly labelRepository: Repository<CommentLabel>,
    private readonly brandsService: BrandsService,
    private readonly oauthTokens: OauthTokensService,
    private readonly platformData: PlatformDataClient,
    private readonly aiProvider: AiProvider,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get<boolean>('SCHEDULER_ENABLED')) return;
    const interval = this.config.get<number>('INSIGHTS_SYNC_INTERVAL_MS') ?? 6 * 60 * 60_000;
    this.timers = [
      setTimeout(() => void this.syncAll(), FIRST_RUN_DELAY_MS),
      setInterval(() => void this.syncAll(), interval),
    ];
    for (const timer of this.timers) timer.unref();
  }

  onApplicationShutdown() {
    for (const timer of this.timers) clearTimeout(timer);
  }

  stateOf(brandId: string): SyncState {
    return this.states.get(brandId) ?? { syncedAt: null, issues: [] };
  }

  async syncOwned(brandId: string, userId: string): Promise<SyncState> {
    await this.brandsService.findOwned(brandId, userId);
    const last = this.states.get(brandId);
    if (last?.syncedAt && Date.now() - Date.parse(last.syncedAt) < MIN_GAP_MS) return last;
    return await this.syncBrand(brandId);
  }

  async syncAll(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const rows = await this.postRepository
        .createQueryBuilder('post')
        .innerJoin('post.schedule', 'schedule')
        .select('DISTINCT schedule.brandId', 'brandId')
        .where('post.publishedAt >= :since', { since: addDays(new Date(), -LOOKBACK_DAYS) })
        .getRawMany<{ brandId: string }>();
      for (const { brandId } of rows) {
        try {
          await this.syncBrand(brandId);
        } catch (error) {
          this.logger.error(`Sinkron wawasan brand ${brandId} gagal`, error as Error);
        }
      }
    } catch (error) {
      this.logger.error('Sinkron wawasan gagal', error as Error);
    } finally {
      this.ticking = false;
    }
  }

  // Permintaan yang bersamaan untuk brand yang sama menunggu proses yang sama.
  syncBrand(brandId: string): Promise<SyncState> {
    const current = this.running.get(brandId);
    if (current) return current;
    const run = this.runBrand(brandId).finally(() => this.running.delete(brandId));
    this.running.set(brandId, run);
    return run;
  }

  // ---------- internal ----------

  private async runBrand(brandId: string): Promise<SyncState> {
    const posts = await this.postRepository.find({
      where: {
        // akun yang sudah diputus tidak punya token, jadi postingnya dilewati
        schedule: { brandId, socialAccount: { id: Not(IsNull()) } },
        publishedAt: MoreThanOrEqual(addDays(new Date(), -LOOKBACK_DAYS)),
      },
      relations: { schedule: { socialAccount: true } },
      order: { publishedAt: 'DESC' },
      take: MAX_POSTS,
    });

    const issues = new Map<string, SyncIssue>();
    const tokens = new Map<string, string>();
    const accounts = new Map(posts.map((p) => [p.schedule.socialAccountId, p.schedule.socialAccount]));
    const report = (accountId: string, issue: PlatformIssue) => {
      // Masalah izin/koneksi lebih berguna bagi pengguna daripada error umum.
      const previous = issues.get(accountId);
      if (previous && previous.issue !== 'error') return;
      const account = accounts.get(accountId)!;
      issues.set(accountId, {
        platform: account.platform,
        accountName: account.accountName,
        issue,
      });
    };

    for (const [accountId, account] of accounts) {
      try {
        const token = await this.oauthTokens.getDecrypted(providerOf(account.platform), accountId);
        const expired = token?.expiredAt && token.expiredAt.getTime() <= Date.now();
        if (token && !expired) tokens.set(accountId, token.accessToken);
        else report(accountId, 'expired');
      } catch {
        report(accountId, 'error');
      }
    }

    const queue = posts.filter(
      (post) => tokens.has(post.schedule.socialAccountId) && !post.platformPostId.startsWith('mock_'),
    );
    const worker = async () => {
      for (let post = queue.shift(); post; post = queue.shift()) {
        const accountId = post.schedule.socialAccountId;
        const ref: PlatformPostRef = {
          platform: post.schedule.socialAccount.platform,
          accountId: post.schedule.socialAccount.accountId,
          platformPostId: post.platformPostId,
          postType: post.schedule.postType,
          accessToken: tokens.get(accountId)!,
        };
        for (const step of [() => this.saveMetrics(post!, ref), () => this.saveComments(post!, ref)]) {
          try {
            const issue = await step();
            if (issue) report(accountId, issue);
          } catch (error) {
            if (error instanceof PlatformDataError) {
              report(accountId, error.issue);
            } else {
              this.logger.error(`Posting ${post.id} gagal disinkronkan`, error as Error);
              report(accountId, 'error');
            }
          }
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    try {
      await this.labelComments(brandId);
    } catch (error) {
      // Tanpa label pun komentar tetap tampil; dicoba lagi pada sinkron berikutnya.
      this.logger.warn(`Analisis komentar brand ${brandId} gagal: ${(error as Error).message}`);
    }

    const state = { syncedAt: new Date().toISOString(), issues: [...issues.values()] };
    this.states.set(brandId, state);
    return state;
  }

  private async saveMetrics(post: PublishedPost, ref: PlatformPostRef): Promise<PlatformIssue | null> {
    const { metrics, issue } = await this.platformData.fetchMetrics(ref);
    if (Object.values(metrics).every((value) => value === undefined)) return issue;

    const snapshotDate = toDateString(new Date());
    // Angka yang kali ini tidak diberikan platform memakai nilai terakhir yang diketahui.
    const previous = await this.snapshotRepository.findOne({
      where: { publishedPostId: post.id },
      order: { snapshotDate: 'DESC' },
    });
    const values = toSnapshotValues(metrics, previous);
    if (previous?.snapshotDate === snapshotDate) {
      await this.snapshotRepository.update(previous.id, values);
    } else {
      await this.snapshotRepository.save(
        this.snapshotRepository.create({ publishedPostId: post.id, snapshotDate, ...values }),
      );
    }
    return issue;
  }

  private async saveComments(post: PublishedPost, ref: PlatformPostRef): Promise<null> {
    const fetched = await this.platformData.fetchComments(ref);
    if (fetched.length === 0) return null;
    const existing = await this.commentRepository.find({
      where: {
        publishedPostId: post.id,
        platformCommentId: In(fetched.map((comment) => comment.platformCommentId)),
      },
      select: { id: true, platformCommentId: true },
      withDeleted: true,
    });
    const known = new Set(existing.map((comment) => comment.platformCommentId));
    const fresh = fetched.filter((comment) => !known.has(comment.platformCommentId));
    await this.commentRepository.save(
      fresh.map((comment) =>
        this.commentRepository.create({ publishedPostId: post.id, ...comment }),
      ),
    );
    return null;
  }

  private async labelComments(brandId: string): Promise<void> {
    const comments = await this.commentRepository
      .createQueryBuilder('comment')
      .innerJoin('comment.publishedPost', 'post')
      .innerJoin('post.schedule', 'schedule')
      .leftJoin('comment.label', 'label')
      .where('schedule.brandId = :brandId AND label.id IS NULL', { brandId })
      .orderBy('comment.commentedAt', 'DESC')
      .take(CLASSIFY_BATCH)
      .getMany();
    if (comments.length === 0) return;
    // Stiker dan gambar tidak punya teks untuk dianalisis, jadi langsung netral.
    const isMedia = (comment: Comment) => comment.message === MEDIA_COMMENT;
    const media = comments.filter(isMedia).map((comment) =>
      this.labelRepository.create({
        commentId: comment.id,
        label: CommentLabelType.NEUTRAL,
        confidence: 1,
        modelName: 'tanpa-teks',
      }),
    );
    if (media.length > 0) await this.labelRepository.save(media);
    const texts = comments.filter((comment) => !isMedia(comment));
    if (texts.length === 0) return;
    const labels = await this.aiProvider.classifyComments(texts.map((c) => c.message));
    const rows = texts.flatMap((comment, index) => {
      const label = labels[index];
      return label
        ? [
            this.labelRepository.create({
              commentId: comment.id,
              label: label.label,
              confidence: label.confidence,
              modelName: label.model,
            }),
          ]
        : [];
    });
    await this.labelRepository.save(rows);
  }
}

export function toSnapshotValues(metrics: PostMetrics, previous: AnalyticsSnapshot | null) {
  const impressions = metrics.views ?? previous?.impressions ?? 0;
  const reach = metrics.reach ?? previous?.reach ?? 0;
  const likes = metrics.likes ?? previous?.likes ?? 0;
  const comments = metrics.comments ?? previous?.comments ?? 0;
  const shares = metrics.shares ?? previous?.shares ?? 0;
  const saves = metrics.saves ?? previous?.saves ?? 0;
  const engagement = likes + comments + shares + saves;
  return {
    impressions,
    reach,
    likes,
    comments,
    shares,
    saves,
    engagement,
    // kolom decimal(6,2)
    engagementRate: Math.min(9999, engagementRate(engagement, reach || impressions)),
    avgReachPerPost: reach,
  };
}
