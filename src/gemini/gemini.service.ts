import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { TooManyRequestsException } from '../common/exceptions/too-many-requests.exception.js';
import { CaptionFromImageDto } from './dto/caption-from-image.dto.js';
import { OptimizePromptDto } from './dto/optimize-prompt.dto.js';
import { DesignSpec } from './interfaces/design-spec.interface.js';

type ChatContent =
  | string
  | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;

interface ChatMessage {
  role: 'system' | 'user';
  content: ChatContent;
}

/**
 * Layanan AI lewat 9router (API kompatibel OpenAI). Nama "Gemini" dan rute
 * /gemini/* dipertahankan karena sudah dipakai aplikasi mobile yang beredar.
 */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly baseUrl: string;
  private readonly apiKey: string;
  readonly modelName: string;
  private readonly imageModel: string;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('NINEROUTER_BASE_URL') ?? '').replace(/\/+$/, '');
    this.apiKey = config.get<string>('NINEROUTER_API_KEY') ?? '';
    this.modelName = config.get<string>('NINEROUTER_MODEL') ?? '';
    this.imageModel = config.get<string>('NINEROUTER_IMAGE_MODEL') ?? '';
  }

  async optimizePrompt(dto: OptimizePromptDto): Promise<DesignSpec> {
    const systemPrompt = `
You are a professional graphic designer and design strategist.

Convert the user's request into a detailed design specification.

Rules:
1. Understand the design purpose and target audience.
2. Select appropriate dimensions in pixels.
3. Create a consistent color palette.
4. Define typography and visual hierarchy.
5. Define layout and visual elements.
6. Write suitable design copy.
7. Return valid JSON only.
8. Do not include markdown or code fences.

Return this JSON structure:

{
  "title": "string",
  "designType": "string",
  "dimensions": { "width": 1080, "height": 1080, "unit": "px" },
  "purpose": "string",
  "targetAudience": "string",
  "style": {
    "theme": "string",
    "mood": "string",
    "colorPalette": ["#000000", "#FFFFFF"],
    "typography": { "heading": "string", "body": "string" }
  },
  "layout": {
    "description": "string",
    "alignment": "string",
    "structure": ["string"]
  },
  "elements": [
    { "type": "string", "content": "string", "position": "string", "description": "string" }
  ],
  "content": {
    "headline": "string",
    "subheadline": "string",
    "body": ["string"],
    "callToAction": "string"
  },
  "visualDirection": "string"
}
`;

    const userPrompt = `
Design request: ${dto.prompt}

Design type: ${dto.designType ?? 'Determine automatically'}
Target audience: ${dto.targetAudience ?? 'Determine automatically'}

Preferred visual style: ${dto.preferredStyle ?? 'Determine automatically'}
Design tone: ${dto.tone ?? 'Determine automatically'}

Orientation: ${dto.orientation ?? 'Portrait'}
Aspect ratio: ${dto.aspectRatio ?? '1:1'}

IMPORTANT:
- Follow the selected visual style.
- Make the design mood and copywriting match the selected tone.
- Follow the requested orientation and aspect ratio.
- Use dimensions that match the requested aspect ratio.
- Keep the design composition suitable for the selected orientation.
`;

    const specification = await this.completeJson<DesignSpec>(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      0.7,
    );

    try {
      this.validateSpecification(specification);
    } catch {
      throw new BadGatewayException('Spesifikasi desain dari layanan AI tidak lengkap.');
    }

    specification.dimensions = this.getDimensions(dto.aspectRatio, dto.orientation);
    return specification;
  }

  async captionFromImage(dto: CaptionFromImageDto): Promise<{
    caption: string;
    hashtags: string[];
  }> {
    const { data, contentType } = await this.fetchImageBytes(dto.imageUrl);

    const platform = dto.platform ?? 'instagram';
    const tone = dto.tone ?? 'Casual';
    const language = dto.language ?? 'id';
    const hashtagCount = dto.hashtagCount ?? 5;
    const brandContext = dto.brandContext?.trim() ?? '';

    const platformGuide: Record<string, string> = {
      instagram:
        'Instagram caption (max 2200 chars, hook in first 125 chars, line breaks ok, emoji boleh).',
      facebook:
        'Facebook post caption (natural tone, boleh lebih panjang, pakai pertanyaan atau CTA di akhir).',
      threads:
        'Threads caption STRICT MAX 500 characters INCLUDING hashtags (count carefully). Short, punchy, one-shot. Cut filler words.',
    };

    const systemPrompt = `
You are an expert social media copywriter for brand accounts.

Look at the image and write a scroll-stopping caption. CRITICAL:
- Do NOT just describe the image. Describing what's visible is boring and adds no value.
- Instead, use what you see as a springboard for an IDEA, insight, story, question, or
  value proposition that would make people stop scrolling and engage.
- Hook in the first line. Lead with the emotion, question, or claim — not the description.
- The image is context; the caption should give something the reader can take away:
  a feeling, a tip, a provocation, a punchline, a reason to care, a reason to act.

Tone: ${tone.toLowerCase()}.
Language: ${language === 'id' ? 'Bahasa Indonesia yang natural (bukan formal/kaku)' : 'natural English'}.
Platform: ${platform.toUpperCase()}. ${platformGuide[platform] ?? platformGuide.instagram}
${brandContext ? `Brand context: "${brandContext}".` : 'No brand context given — keep it versatile but intentional.'}

Hashtags: ${hashtagCount} relevant, specific hashtags (not generic like #love #photooftheday).
Lowercase, no spaces, no # prefix. Put them in the hashtags array, NOT in the caption.

Return ONLY valid JSON, no markdown fences:
{
  "caption": "string (hook + body, no hashtags)",
  "hashtags": ["specifictag1", "nichedtag2"]
}
`.trim();

    const userText = `Write the caption based on what you see.`;

    const parsed = await this.completeJson<{ caption?: string; hashtags?: string[] }>(
      [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: `data:${contentType};base64,${data.toString('base64')}` },
            },
            { type: 'text', text: userText },
          ],
        },
      ],
      0.8,
    );

    if (!parsed?.caption || typeof parsed.caption !== 'string') {
      throw new BadGatewayException('Caption dari layanan AI kosong.');
    }

    const hashtags = Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .filter((tag): tag is string => typeof tag === 'string')
          .map((tag) => tag.replace(/^#+/, '').trim())
          .filter((tag) => tag.length > 0)
          .slice(0, hashtagCount)
      : [];

    return {
      caption: parsed.caption.trim(),
      hashtags,
    };
  }

  // Membuat gambar, atau mengedit `image` kalau diisi. Mengembalikan byte gambar apa adanya.
  async generateImage(input: {
    prompt: string;
    aspectRatio?: string;
    image?: Buffer;
  }): Promise<Buffer> {
    if (!this.baseUrl || !this.imageModel) {
      throw new ServiceUnavailableException('Model gambar AI belum dikonfigurasi.');
    }
    let result: { b64_json?: unknown; url?: unknown } | undefined;
    try {
      const response = await axios.post(
        `${this.baseUrl}/images/generations`,
        {
          model: this.imageModel,
          prompt: input.prompt,
          n: 1,
          response_format: 'b64_json',
          ...(input.aspectRatio ? { aspect_ratio: input.aspectRatio } : {}),
          ...(input.image
            ? { image: `data:image/png;base64,${input.image.toString('base64')}` }
            : {}),
        },
        {
          headers: this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {},
          timeout: 150_000,
          maxBodyLength: 30 * 1024 * 1024,
        },
      );
      result = response.data?.data?.[0];
    } catch (error) {
      const err = error as {
        message?: string;
        code?: string;
        response?: { status?: number; data?: { error?: { message?: string } } };
      };
      this.logger.error(
        `9router gagal membuat gambar. model=${this.imageModel} status=${err?.response?.status} code=${err?.code} message=${err?.response?.data?.error?.message ?? err?.message}`,
      );
      throw this.handleAiError(err);
    }
    if (typeof result?.b64_json === 'string' && result.b64_json) {
      return Buffer.from(result.b64_json, 'base64');
    }
    if (typeof result?.url === 'string' && result.url) {
      return (await this.fetchImageBytes(result.url)).data;
    }
    // Biasanya karena permintaan ditolak filter keamanan model.
    throw new BadGatewayException('AI tidak menghasilkan gambar. Coba ubah prompt atau gambarnya.');
  }

  async completeJson<T>(messages: ChatMessage[], temperature: number): Promise<T> {
    if (!this.baseUrl || !this.modelName) {
      throw new ServiceUnavailableException('Layanan AI belum dikonfigurasi.');
    }

    let content: unknown;
    try {
      const response = await axios.post(
        `${this.baseUrl}/chat/completions`,
        { model: this.modelName, messages, temperature, stream: false },
        {
          headers: this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {},
          timeout: 80_000,
        },
      );
      content = response.data?.choices?.[0]?.message?.content;
    } catch (error) {
      // Jangan log objek error utuh: config axios memuat API key.
      const err = error as { message?: string; code?: string; response?: { status?: number } };
      this.logger.error(
        `9router gagal. model=${this.modelName} status=${err?.response?.status} code=${err?.code} message=${err?.message}`,
      );
      throw this.handleAiError(err);
    }

    if (typeof content !== 'string' || !content.trim()) {
      this.logger.error(`9router tidak mengembalikan teks. model=${this.modelName}`);
      throw new BadGatewayException('Layanan AI tidak mengembalikan jawaban.');
    }

    // Tidak semua model di balik 9router punya mode JSON, jadi JSON-nya bisa
    // terbungkus code fence atau kalimat pengantar.
    const start = content.indexOf('{');
    const end = content.lastIndexOf('}');
    try {
      return JSON.parse(content.slice(start, end + 1)) as T;
    } catch {
      this.logger.error(`9router mengembalikan JSON tidak valid. model=${this.modelName}`);
      throw new BadGatewayException('Layanan AI menghasilkan JSON yang tidak valid.');
    }
  }

  async fetchImageBytes(url: string): Promise<{
    data: Buffer;
    contentType: string;
  }> {
    try {
      const response = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer',
        timeout: 15000,
        maxContentLength: 10 * 1024 * 1024,
        validateStatus: (s) => s >= 200 && s < 300,
      });
      const contentType =
        (response.headers['content-type'] as string | undefined)?.split(';')[0]?.trim() ??
        'image/jpeg';
      if (!/^image\//i.test(contentType)) {
        throw new BadRequestException(`URL bukan gambar (content-type=${contentType}).`);
      }
      return { data: Buffer.from(response.data), contentType };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const err = error as { message?: string; code?: string; response?: { status?: number } };
      this.logger.warn(
        `Gagal fetch gambar untuk caption. url=${url} status=${err?.response?.status} code=${err?.code} message=${err?.message}`,
      );
      throw new BadRequestException(
        `Tidak bisa mengakses gambar (${err?.response?.status ?? err?.code ?? 'unknown'}).`,
      );
    }
  }

  private getDimensions(
    aspectRatio?: string,
    orientation?: string,
  ): { width: number; height: number; unit: 'px' } {
    const dimensions: Record<string, { width: number; height: number }> = {
      '1:1': { width: 1080, height: 1080 },
      '16:9': { width: 1920, height: 1080 },
      '5:4': { width: 1350, height: 1080 },
      '4:3': { width: 1440, height: 1080 },
      '3:2': { width: 1620, height: 1080 },
      '2:1': { width: 2160, height: 1080 },
      '9:16': { width: 1080, height: 1920 },
      '4:5': { width: 1080, height: 1350 },
      '3:4': { width: 1080, height: 1440 },
      '2:3': { width: 1080, height: 1620 },
      '1:2': { width: 1080, height: 2160 },
    };
    const selected = dimensions[aspectRatio ?? '1:1'] ?? dimensions['1:1'];
    if (aspectRatio && dimensions[aspectRatio]) {
      return { width: selected.width, height: selected.height, unit: 'px' };
    }
    const isLandscape = orientation === 'Landscape';
    let width = selected.width;
    let height = selected.height;
    if (isLandscape && width < height) [width, height] = [height, width];
    else if (!isLandscape && width > height) [width, height] = [height, width];
    return { width, height, unit: 'px' };
  }

  private handleAiError(err: { code?: string; response?: { status?: number } }) {
    const status = err.response?.status;
    const code = err.code;
    if (status === 401 || status === 403) {
      // Bukan 401 ke klien: yang salah kredensial server, bukan sesi pengguna.
      return new ServiceUnavailableException('Autentikasi ke layanan AI gagal.');
    }
    if (status === 429) {
      return new TooManyRequestsException('Batas penggunaan AI tercapai. Coba lagi nanti.');
    }
    if (status === 408 || status === 504 || code === 'ETIMEDOUT' || code === 'ECONNABORTED') {
      return new GatewayTimeoutException('Layanan AI tidak merespons tepat waktu.');
    }
    if (status === undefined || status >= 500) {
      return new ServiceUnavailableException('Layanan AI sedang tidak tersedia.');
    }
    return new BadGatewayException('Gagal memperoleh jawaban dari layanan AI.');
  }

  private validateSpecification(spec: DesignSpec) {
    if (
      !spec ||
      !spec.title ||
      !spec.designType ||
      !spec.dimensions ||
      !spec.style ||
      !spec.layout ||
      !spec.content
    ) {
      throw new Error('Invalid design specification');
    }
    if (
      !Number.isFinite(spec.dimensions.width) ||
      !Number.isFinite(spec.dimensions.height) ||
      spec.dimensions.width <= 0 ||
      spec.dimensions.height <= 0
    ) {
      throw new Error('Invalid design dimensions');
    }
  }
}
