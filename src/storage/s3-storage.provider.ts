import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import {
  CreateUploadIntentInput,
  PutObjectInput,
  PutObjectResult,
  StorageProvider,
  UploadIntent,
} from './storage-provider.js';

const UPLOAD_URL_TTL_SECONDS = 15 * 60; // 15 menit
const MAX_SIZE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB — selaras dengan MAX_BYTES di DTO

// S3-compatible storage. Satu kelas, jalan untuk AWS S3, Cloudflare R2,
// DigitalOcean Spaces, dan MinIO (local dev).
//
// Env:
//   STORAGE_DRIVER=s3
//   S3_ENDPOINT=https://s3.us-east-1.amazonaws.com  (atau endpoint R2 / MinIO)
//   S3_REGION=us-east-1                             (R2: "auto")
//   S3_BUCKET=vibr-media
//   S3_ACCESS_KEY_ID=...
//   S3_SECRET_ACCESS_KEY=...
//   S3_FORCE_PATH_STYLE=false | true                (MinIO: true, R2/S3: false)
//   STORAGE_BASE_URL=https://cdn.example.com         (public base url; sudah ada)
@Injectable()
export class S3StorageProvider extends StorageProvider {
  private readonly logger = new Logger(S3StorageProvider.name);
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBase: string;

  constructor(config: ConfigService) {
    super();
    const endpoint = config.getOrThrow<string>('S3_ENDPOINT');
    const region = config.get<string>('S3_REGION') ?? 'auto';
    this.bucket = config.getOrThrow<string>('S3_BUCKET');
    const accessKeyId = config.getOrThrow<string>('S3_ACCESS_KEY_ID');
    const secretAccessKey = config.getOrThrow<string>('S3_SECRET_ACCESS_KEY');
    const forcePathStyle = parseBool(config.get<string>('S3_FORCE_PATH_STYLE'));
    this.publicBase = (config.get<string>('STORAGE_BASE_URL') ?? '').replace(/\/+$/, '');
    if (!this.publicBase) {
      throw new InternalServerErrorException(
        'STORAGE_BASE_URL wajib di-set untuk driver s3 (URL publik bucket).',
      );
    }

    this.client = new S3Client({
      endpoint,
      region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle,
    });
  }

  publicUrl(storageKey: string): string {
    const cleaned = storageKey.replace(/^\/+/, '');
    return `${this.publicBase}/${cleaned}`;
  }

  async createUploadIntent(input: CreateUploadIntentInput): Promise<UploadIntent> {
    if (input.size <= 0 || input.size > MAX_SIZE_BYTES) {
      throw new BadRequestException('Ukuran file tidak valid');
    }
    if (!input.mimeType || !/^[a-z0-9]+\/[a-z0-9.+-]+$/i.test(input.mimeType)) {
      throw new BadRequestException('MIME type tidak valid');
    }

    const storageKey = this.buildKey(input);

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: storageKey,
      ContentType: input.mimeType,
    });

    let uploadUrl: string;
    try {
      uploadUrl = await getSignedUrl(this.client, command, {
        expiresIn: UPLOAD_URL_TTL_SECONDS,
      });
    } catch (error) {
      this.logger.error('Gagal buat presigned URL S3', error as Error);
      throw new InternalServerErrorException('Gagal menyiapkan upload');
    }

    return {
      method: 'PUT',
      uploadUrl,
      headers: { 'Content-Type': input.mimeType },
      storageKey,
      expiresAt: new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
    };
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    if (!input.body || input.body.length === 0) {
      throw new BadRequestException('Body kosong, tidak bisa upload.');
    }
    if (input.body.length > MAX_SIZE_BYTES) {
      throw new BadRequestException('Ukuran file melebihi batas.');
    }
    if (!input.mimeType || !/^[a-z0-9]+\/[a-z0-9.+-]+$/i.test(input.mimeType)) {
      throw new BadRequestException('MIME type tidak valid');
    }

    const storageKey = this.buildKey({
      brandId: input.brandId,
      filename: input.filename,
      mimeType: input.mimeType,
      size: input.body.length,
    });

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
          Body: input.body,
          ContentType: input.mimeType,
        }),
      );
    } catch (error) {
      this.logger.error('Gagal upload buffer ke S3', error as Error);
      throw new InternalServerErrorException('Gagal menyimpan file ke storage.');
    }

    return { storageKey, size: input.body.length };
  }

  async delete(storageKey: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }),
      );
    } catch (error) {
      this.logger.warn(
        `Gagal hapus objek ${storageKey} dari S3: ${(error as Error).message}`,
      );
      // Tidak melempar — hapus storage objek bersifat best-effort, metadata
      // di DB sudah soft-deleted.
    }
  }

  // --- Key naming --------------------------------------------------------

  // Selaras dengan contoh di MediaAsset.storageKey:
  //   "brands/<brandId>/2026/10/<uuid>.<ext>"
  private buildKey(input: CreateUploadIntentInput): string {
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const ext = extensionFor(input.filename, input.mimeType);
    const prefix = input.purpose === 'thumbnail' ? 'thumb/' : '';
    return `brands/${input.brandId}/${yyyy}/${mm}/${prefix}${randomUUID()}${ext}`;
  }
}

function parseBool(value: string | boolean | undefined): boolean {
  if (typeof value === 'boolean') return value;
  return value === 'true' || value === '1';
}

function extensionFor(filename: string, mimeType: string): string {
  const fromFilename = filename.includes('.')
    ? '.' + filename.split('.').pop()!.toLowerCase()
    : '';
  if (fromFilename && /^[a-z0-9.]{1,10}$/i.test(fromFilename.slice(1))) {
    return fromFilename;
  }
  // Fallback kasar dari mime.
  const [, sub] = mimeType.toLowerCase().split('/');
  return sub ? `.${sub.split('+')[0]}` : '';
}
