import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import { Brackets, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { TokenEncryption } from '../common/utils/token-encryption.js';
import { CanvaService } from '../canva/canva.service.js';
import { GeminiService } from '../gemini/gemini.service.js';
import { DesignSpec } from '../gemini/interfaces/design-spec.interface.js';
import { MediaOrigin, MediaType } from '../common/enums.js';
import { MediaService } from '../media/media.service.js';
import { StorageService } from '../storage/storage.service.js';
import { MediaAsset } from '../media/entities/media-asset.entity.js';
import { CanvaDesignAdapterService } from './canva-design-adapter.service.js';
import { DesignHistoryQueryDto } from './dto/design-history-query.dto.js';
import { GenerateDesignDto } from './dto/generate-design.dto.js';
import { DesignJob } from './entities/design-job.entity.js';

@Injectable()
export class GeneratorService {
  private readonly logger = new Logger(GeneratorService.name);

  constructor(
    @InjectRepository(DesignJob)
    private readonly jobRepository: Repository<DesignJob>,
    private readonly gemini: GeminiService,
    private readonly canva: CanvaService,
    private readonly adapter: CanvaDesignAdapterService,
    private readonly media: MediaService,
    private readonly storage: StorageService,
  ) {}

  // Simpan hasil generator (PNG dari exportDesignPng) ke COS + register di
  // media_assets dengan origin=IMAGE_AI. Dipanggil dari POST
  // /generator/:jobId/save-to-library.
  async saveToLibrary(
    userId: string,
    jobId: string,
    brandId: string,
  ): Promise<MediaAsset> {
    const png = await this.exportDesignPng(userId, jobId);
    const put = await this.storage.putObject({
      brandId,
      filename: png.filename,
      mimeType: png.contentType,
      body: png.buffer,
    });
    return this.media.create(brandId, userId, {
      storageKey: put.storageKey,
      filename: png.filename,
      mimeType: png.contentType,
      size: put.size,
      type: MediaType.IMAGE,
      origin: MediaOrigin.CANVA,
    });
  }

  // ================= MCP response helpers =================
  private extractMcpData(response: any): Record<string, any> {
    if (response?.isError) {
      throw new BadGatewayException('Canva MCP gagal memproses permintaan desain.');
    }
    if (response?.structuredContent) return response.structuredContent;
    const textContent = response?.content?.find((item: any) => item.type === 'text')?.text;
    if (typeof textContent === 'string') {
      try {
        return JSON.parse(textContent);
      } catch {
        throw new BadGatewayException('Respons Canva MCP bukan JSON yang valid.');
      }
    }
    throw new BadGatewayException('Canva MCP tidak mengembalikan data job.');
  }

  private decryptContinuationToken(value: string): string {
    return TokenEncryption.isEncrypted(value) ? TokenEncryption.decrypt(value) : value;
  }

  private getCanvaFormat(aspectRatio?: string, _orientation?: string): string | undefined {
    const mapping: Record<string, string> = {
      '1:1': 'Instagram Post',
      '16:9': 'Presentation (16:9)',
      '5:4': 'Photo (Landscape)',
      '4:3': 'Presentation (4:3)',
      '3:2': 'Photo (Landscape)',
      '2:1': 'Banner (Landscape)',
      '9:16': 'Instagram Story',
      '4:5': 'Instagram Portrait Post',
      '3:4': 'Poster (Portrait)',
      '2:3': 'Pinterest Pin',
      '1:2': 'Infographic (Portrait)',
    };
    return aspectRatio ? mapping[aspectRatio] : undefined;
  }

  // Ambil job beserta kolom select:false. Return null kalau tidak ketemu.
  private async findJobForUser(jobId: string, userId: string, withSecret = false) {
    const qb = this.jobRepository
      .createQueryBuilder('j')
      .where('j.id = :jobId AND j.user_id = :userId', { jobId, userId });
    if (withSecret) qb.addSelect('j.continuationToken');
    return qb.getOne();
  }

  // ================= generate =================
  async generate(userId: string, dto: GenerateDesignDto) {
    try {
      const specification = await this.gemini.optimizePrompt(dto);
      return await this.createDesignJob(userId, dto, specification);
    } catch (error) {
      this.handleGenerationError(error);
    }
  }

  private async getDesignPages(userId: string, designId: string) {
    try {
      const response = await this.canva.execute(userId, 'get-design-pages', {
        design_id: designId,
        user_intent: 'Retrieve page thumbnails to preview the generated Canva design.',
        offset: 1,
        limit: 100,
      });
      const result = this.extractMcpData(response);
      if (!Array.isArray(result?.items)) {
        this.logger.warn('get-design-pages tidak mengembalikan array items.');
        return [];
      }
      return result.items
        .filter((item: any) => typeof item?.thumbnail?.url === 'string')
        .map((item: any) => ({
          index: item.index,
          thumbnail: {
            url: item.thumbnail.url,
            width: item.thumbnail.width,
            height: item.thumbnail.height,
          },
        }));
    } catch (error) {
      this.logger.error(
        'Gagal mengambil design pages:',
        error instanceof Error ? error.stack : String(error),
      );
      return [];
    }
  }

  // ================= status / polling =================
  async getJobStatus(userId: string, jobId: string) {
    const job = await this.findJobForUser(jobId, userId, true);
    if (!job) throw new NotFoundException('Design job tidak ditemukan.');

    // Sudah terminal — langsung kembalikan.
    if (job.status === 'completed' || job.status === 'failed') {
      const design = job.designResult as { id: string; url: string; edit_url?: string } | null;
      const pages = job.status === 'completed' && design?.id
        ? await this.getDesignPages(userId, design.id)
        : [];
      return {
        jobId: job.id,
        status: job.status,
        specification: job.specification,
        design: design ? { ...design, pages } : null,
        failure: job.failure,
        completedAt: job.completedAt,
      };
    }

    // Belum waktunya polling.
    if (job.nextPollAt && job.nextPollAt.getTime() > Date.now()) {
      const retryAfterSeconds = Math.ceil((job.nextPollAt.getTime() - Date.now()) / 1000);
      return {
        jobId: job.id,
        status: job.status,
        retryAfterSeconds,
        instructions: `Wait ${retryAfterSeconds} seconds before polling again.`,
      };
    }

    if (!job.continuationToken) {
      throw new BadGatewayException('Continuation token tidak tersedia untuk job ini.');
    }

    const storedToken = job.continuationToken;
    const continuationToken = this.decryptContinuationToken(storedToken);
    const encryptedToken = TokenEncryption.isEncrypted(storedToken)
      ? storedToken
      : TokenEncryption.encrypt(continuationToken);

    const now = new Date();
    const lockUntil = new Date(now.getTime() + 90_000);

    // Polling lock atomic: hanya satu request yang menang.
    const lockResult = await this.jobRepository
      .createQueryBuilder()
      .update(DesignJob)
      .set({ nextPollAt: lockUntil, continuationToken: encryptedToken })
      .where('id = :id AND user_id = :userId AND status = :status AND continuation_token = :token', {
        id: job.id,
        userId,
        status: job.status,
        token: storedToken,
      })
      .andWhere(
        new Brackets((qb) => qb.where('next_poll_at IS NULL').orWhere('next_poll_at <= :now', { now })),
      )
      .execute();

    if (!lockResult.affected) {
      // Request lain sedang memproses — kembalikan snapshot terbaru.
      const latest = await this.findJobForUser(jobId, userId);
      if (!latest) throw new NotFoundException('Design job tidak ditemukan.');
      if (latest.status === 'completed' || latest.status === 'failed') {
        const design = latest.designResult as { id: string; url: string; edit_url?: string } | null;
        const pages = latest.status === 'completed' && design?.id
          ? await this.getDesignPages(userId, design.id)
          : [];
        return {
          jobId: latest.id,
          status: latest.status,
          specification: latest.specification,
          design: design ? { ...design, pages } : null,
          failure: latest.failure,
          completedAt: latest.completedAt,
        };
      }
      const retryAfterSeconds = latest.nextPollAt
        ? Math.max(1, Math.ceil((latest.nextPollAt.getTime() - Date.now()) / 1000))
        : 1;
      return {
        jobId: latest.id,
        status: latest.status,
        retryAfterSeconds,
        instructions: `Wait ${retryAfterSeconds} seconds before polling again.`,
      };
    }

    try {
      const mcpResponse = await this.canva.execute(userId, 'get-create-design-async-job', {
        job_id: job.canvaJobId,
        continuation_token: continuationToken,
        user_intent: 'Check the status and retrieve the generated Canva design.',
      });
      const result = this.extractMcpData(mcpResponse);

      const validStatuses = ['pending', 'in_progress', 'polled_too_early', 'completed', 'failed'];
      if (!validStatuses.includes(result.status)) {
        throw new BadGatewayException('Canva mengembalikan status job yang tidak dikenal.');
      }

      const updateData: QueryDeepPartialEntity<DesignJob> = { status: result.status };

      if (result.continuation_token) {
        updateData.continuationToken = TokenEncryption.encrypt(result.continuation_token);
      }
      if (result.polling_policy) {
        const waitSeconds = Math.max(1, Math.ceil(Number(result.polling_policy.wait_seconds)));
        if (!Number.isFinite(waitSeconds)) {
          throw new BadGatewayException('Polling policy Canva tidak valid.');
        }
        updateData.pollingWaitSeconds = waitSeconds;
        updateData.nextPollAt = new Date(Date.now() + waitSeconds * 1000);
      } else {
        updateData.pollingWaitSeconds = null;
        updateData.nextPollAt = null;
      }

      if (result.status === 'completed') {
        if (!result.design?.id || !result.design?.url) {
          throw new BadGatewayException('Job selesai tapi data desain tidak lengkap.');
        }
        updateData.designResult = result.design;
        updateData.completedAt = new Date();
        updateData.continuationToken = null;
        updateData.failure = null;
      }
      if (result.status === 'failed') {
        updateData.failure = result.failure ?? null;
        updateData.continuationToken = null;
        updateData.completedAt = null;
      }

      const saveResult = await this.jobRepository
        .createQueryBuilder()
        .update(DesignJob)
        .set(updateData)
        .where('id = :id AND user_id = :userId AND next_poll_at = :lockUntil', {
          id: job.id,
          userId,
          lockUntil,
        })
        .execute();

      if (!saveResult.affected) {
        throw new ServiceUnavailableException(
          'Polling job diambil alih proses lain. Silakan periksa status job kembali.',
        );
      }

      const updatedJob = await this.findJobForUser(jobId, userId);
      if (!updatedJob) throw new NotFoundException('Design job tidak ditemukan.');

      const design = updatedJob.designResult as { id: string; url: string; edit_url?: string } | null;
      const pages = updatedJob.status === 'completed' && design?.id
        ? await this.getDesignPages(userId, design.id)
        : [];

      return {
        jobId: updatedJob.id,
        status: updatedJob.status,
        specification: updatedJob.specification,
        design: design ? { ...design, pages } : null,
        failure: updatedJob.failure,
        polling: result.polling_policy
          ? {
              waitSeconds: result.polling_policy.wait_seconds,
              instructions: result.polling_policy.instructions,
            }
          : null,
        completedAt: updatedJob.completedAt,
      };
    } catch (error) {
      // Lepas lock kalau masih milik request ini.
      try {
        await this.jobRepository
          .createQueryBuilder()
          .update(DesignJob)
          .set({ nextPollAt: new Date() })
          .where('id = :id AND user_id = :userId AND next_poll_at = :lockUntil', {
            id: job.id,
            userId,
            lockUntil,
          })
          .execute();
      } catch {
        this.logger.warn('Gagal melepas polling lock.');
      }
      if (error instanceof HttpException) throw error;
      this.logger.error('Error tak terduga saat polling.');
      throw new InternalServerErrorException('Gagal memeriksa status design generation.');
    }
  }

  // ================= history =================
  async getDesignHistory(userId: string, query: DesignHistoryQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    if (!Number.isInteger(page) || !Number.isInteger(limit) || page < 1 || limit < 1 || limit > 100) {
      throw new BadRequestException('Parameter pagination tidak valid.');
    }
    const skip = (page - 1) * limit;

    const qb = this.jobRepository
      .createQueryBuilder('j')
      .where('j.user_id = :userId', { userId });
    if (query.status) qb.andWhere('j.status = :status', { status: query.status });
    if (query.search?.trim()) qb.andWhere('j.prompt ILIKE :search', { search: `%${query.search.trim()}%` });
    qb.orderBy('j.created_at', (query.sort ?? 'desc').toUpperCase() as 'ASC' | 'DESC')
      .skip(skip)
      .take(limit);

    const [jobs, total] = await qb.getManyAndCount();

    return {
      items: jobs.map((job) => ({
        id: job.id,
        status: job.status,
        prompt: job.prompt,
        title: (job.specification as any)?.title ?? job.prompt,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        completedAt: job.completedAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
    };
  }

  async getDesignDetail(userId: string, jobId: string) {
    const job = await this.findJobForUser(jobId, userId);
    if (!job) throw new NotFoundException('Design tidak ditemukan.');
    return {
      jobId: job.id,
      status: job.status,
      prompt: job.prompt,
      title: (job.specification as any)?.title ?? job.prompt,
      specification: job.specification,
      design: job.designResult,
      failure: job.failure,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      completedAt: job.completedAt,
    };
  }

  // ================= create =================
  private createGenerationInput(dto: GenerateDesignDto) {
    return {
      prompt: dto.prompt,
      designType: dto.designType ?? null,
      targetAudience: dto.targetAudience ?? null,
      preferredStyle: dto.preferredStyle ?? null,
      tone: dto.tone ?? null,
      orientation: dto.orientation ?? null,
      aspectRatio: dto.aspectRatio ?? null,
      brandKitId: dto.brandKitId ?? null,
    };
  }

  private async createDesignJob(userId: string, dto: GenerateDesignDto, specification: DesignSpec) {
    const references = this.validateReferences(dto.references ?? []);
    const brief = this.adapter.toCanvaBrief(specification);
    const format = this.getCanvaFormat(dto.aspectRatio, dto.orientation);

    const args: Record<string, unknown> = {
      brief,
      ...(format ? { format } : {}),
      user_intent: `Create an editable ${specification.designType} design with the requested canvas orientation and aspect ratio.`,
    };
    if (dto.brandKitId) args.brand_kit_id = dto.brandKitId;
    if (references.length > 0) args.references = references;

    this.logger.log('Submitting Canva design generation job.');
    const mcpResponse = await this.canva.execute(userId, 'create-design', args);
    const canvaJob = this.extractMcpData(mcpResponse);

    if (!canvaJob.job_id) {
      throw new BadGatewayException('Canva tidak mengembalikan job_id.');
    }

    const generationInput = this.createGenerationInput(dto);

    const saved = await this.jobRepository.save(
      this.jobRepository.create({
        userId,
        canvaJobId: canvaJob.job_id,
        continuationToken: canvaJob.continuation_token
          ? TokenEncryption.encrypt(canvaJob.continuation_token)
          : null,
        status: canvaJob.status ?? 'pending',
        prompt: dto.prompt,
        specification: specification as unknown as Record<string, unknown>,
        generationInput,
        pollingWaitSeconds: canvaJob.polling_policy?.wait_seconds ?? null,
        nextPollAt: canvaJob.polling_policy?.wait_seconds
          ? new Date(Date.now() + canvaJob.polling_policy.wait_seconds * 1000)
          : null,
        failure: canvaJob.failure ?? null,
      }),
    );

    return {
      jobId: saved.id,
      status: saved.status,
      specification: saved.specification,
      polling: canvaJob.polling_policy
        ? {
            waitSeconds: canvaJob.polling_policy.wait_seconds,
            instructions: canvaJob.polling_policy.instructions,
          }
        : null,
    };
  }

  private handleGenerationError(error: unknown): never {
    if (error instanceof HttpException) throw error;
    this.logger.error('Error tak terduga saat design generation.');
    throw new InternalServerErrorException('Gagal membuat design generation job.');
  }

  private validateReferences(references: string[] = []): string[] {
    if (!Array.isArray(references)) throw new BadRequestException('Daftar reference image tidak valid.');
    if (references.length > 10) throw new BadRequestException('Maksimal 10 reference image per desain.');
    if (references.some((id) => typeof id !== 'string' || !id.trim())) {
      throw new BadRequestException('Terdapat mediaId reference image yang tidak valid.');
    }
    const normalized = references.map((id) => id.trim());
    if (new Set(normalized).size !== normalized.length) {
      throw new BadRequestException('Reference image tidak boleh duplikat.');
    }
    return normalized;
  }

  // ================= export PNG =================
  async exportDesignPng(userId: string, jobId: string) {
    const job = await this.jobRepository.findOne({
      where: { id: jobId, userId, status: 'completed' },
    });
    if (!job) throw new NotFoundException('Design job tidak ditemukan.');

    const design = job.designResult as { id?: string } | null;
    if (!design?.id) throw new NotFoundException('Design ID tidak ditemukan.');

    const formatsResponse = await this.canva.execute(userId, 'get-export-formats', {
      design_id: design.id,
      user_intent: 'Check PNG export support for downloading this design.',
    });
    const formats = this.extractMcpData(formatsResponse);
    if (!formats?.formats?.png) throw new BadRequestException('PNG tidak didukung untuk desain ini.');

    const exportResponse = await this.canva.execute(userId, 'export-design', {
      design_id: design.id,
      format: { type: 'png', lossless: true, export_quality: 'pro' },
      user_intent: 'Export this Canva design as a PNG image for download.',
    });
    const exportData = this.extractMcpData(exportResponse);
    const downloadUrl = exportData?.job?.urls?.[0];
    if (!downloadUrl) throw new BadGatewayException('URL hasil ekspor PNG tidak tersedia.');

    try {
      const fileResponse = await axios.get(downloadUrl, {
        responseType: 'arraybuffer',
        timeout: 60000,
        maxRedirects: 5,
        headers: { Accept: 'image/png' },
      });
      const buffer = Buffer.from(fileResponse.data);
      const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (!buffer.subarray(0, 8).equals(pngSignature)) {
        this.logger.error(
          `Invalid PNG. Content-Type: ${fileResponse.headers['content-type']}, Size: ${buffer.length}`,
        );
        throw new BadGatewayException('File hasil ekspor Canva bukan PNG yang valid.');
      }
      return { buffer, filename: `design-${design.id}.png`, contentType: 'image/png' };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new BadGatewayException('Gagal mengunduh file PNG dari Canva.');
    }
  }
}
