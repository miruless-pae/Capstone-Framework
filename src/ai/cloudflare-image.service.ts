import {
  BadGatewayException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AspectRatio } from '../common/enums.js';
import { TooManyRequestsException } from '../common/exceptions/too-many-requests.exception.js';

// Worker menerima lebar/tinggi 256..1920. Sekitar 1 megapiksel, kelipatan 16, rasionya persis.
const DIMENSIONS: Record<AspectRatio, [width: number, height: number]> = {
  [AspectRatio.SQUARE]: [1024, 1024],
  [AspectRatio.WIDE]: [1280, 720],
  [AspectRatio.LANDSCAPE]: [1120, 896],
  [AspectRatio.CLASSIC_LANDSCAPE]: [1152, 864],
  [AspectRatio.THREE_TWO]: [1248, 832],
  [AspectRatio.TWO_ONE]: [1440, 720],
  [AspectRatio.STORY]: [720, 1280],
  [AspectRatio.PORTRAIT]: [896, 1120],
  [AspectRatio.CLASSIC_PORTRAIT]: [864, 1152],
  [AspectRatio.TWO_THREE]: [832, 1248],
  [AspectRatio.ONE_TWO]: [720, 1440],
};

const TIMEOUT_MS = 180_000;

/**
 * Buat Gambar lewat Cloudflare Worker (FLUX.2 Klein).
 * Asalnya dari repo Gezsyx/backend-ai-image-generator.
 */
@Injectable()
export class CloudflareImageService {
  // Model FLUX.2 Klein hanya menerima gambar referensi di bawah 512x512.
  static readonly MAX_REFERENCE_SIDE = 511;

  private readonly logger = new Logger(CloudflareImageService.name);
  private readonly url: string;
  private readonly secret: string;

  constructor(config: ConfigService) {
    this.url = config.get<string>('CLOUDFLARE_WORKER_URL') ?? '';
    this.secret = config.get<string>('CLOUDFLARE_WORKER_SECRET') ?? '';
  }

  get enabled(): boolean {
    return Boolean(this.url && this.secret);
  }

  async generate(input: {
    prompt: string;
    aspectRatio: AspectRatio;
    references: Buffer[]; // PNG
  }): Promise<Buffer> {
    const [width, height] = DIMENSIONS[input.aspectRatio];
    const form = new FormData();
    form.append('prompt', input.prompt);
    form.append('width', String(width));
    form.append('height', String(height));
    input.references.forEach((image, index) => {
      form.append(
        `references_${index}`,
        new Blob([new Uint8Array(image)], { type: 'image/png' }),
        `referensi-${index + 1}.png`,
      );
    });

    let response: Response;
    let body: Buffer;
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.secret}` },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Cloudflare Worker tidak terjangkau: ${err.name} ${err.message}`);
      if (err.name === 'TimeoutError') {
        throw new GatewayTimeoutException('Pembuatan gambar terlalu lama. Coba lagi.');
      }
      throw new ServiceUnavailableException('Layanan gambar AI sedang tidak tersedia.');
    }

    if (!response.ok) {
      const detail = body.toString('utf8').slice(0, 500);
      this.logger.error(`Cloudflare Worker gagal. status=${response.status} message=${detail}`);
      throw this.toException(response.status, detail);
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.startsWith('image/') || body.length === 0) {
      this.logger.error(`Cloudflare Worker tidak mengirim gambar. content-type=${contentType}`);
      throw new BadGatewayException('AI tidak menghasilkan gambar. Coba ubah prompt atau gambarnya.');
    }
    return body;
  }

  private toException(status: number, detail: string) {
    // Jatah gratis harian Workers AI dihitung dalam "neurons".
    if (status === 429 || /neurons|daily free allocation/i.test(detail)) {
      return new TooManyRequestsException('Batas pembuatan gambar hari ini tercapai. Coba lagi besok.');
    }
    if (status === 401 || status === 403) {
      return new ServiceUnavailableException('Autentikasi ke layanan gambar AI gagal.');
    }
    if (status === 408 || status === 504) {
      return new GatewayTimeoutException('Pembuatan gambar terlalu lama. Coba lagi.');
    }
    return new ServiceUnavailableException('Layanan gambar AI sedang tidak tersedia.');
  }
}
