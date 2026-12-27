import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import axios from 'axios';
import { TooManyRequestsException } from '../common/exceptions/too-many-requests.exception.js';
import { CaptionFromImageDto } from './dto/caption-from-image.dto.js';
import { OptimizePromptDto } from './dto/optimize-prompt.dto.js';
import { DesignSpec } from './interfaces/design-spec.interface.js';

@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly genAI: GoogleGenerativeAI;
  private readonly modelName: string;

  constructor(config: ConfigService) {
    this.genAI = new GoogleGenerativeAI(config.getOrThrow<string>('GEMINI_API_KEY'));
    this.modelName = config.get<string>('GEMINI_MODEL') ?? 'gemini-2.5-flash';
  }

  async optimizePrompt(dto: OptimizePromptDto): Promise<DesignSpec> {
    const model = this.genAI.getGenerativeModel({
      model: this.modelName,
      generationConfig: { responseMimeType: 'application/json', temperature: 0.7 },
    });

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

    let responseText: string;
    try {
      const result = await model.generateContent([systemPrompt, userPrompt]);
      responseText = result.response.text();
    } catch (error) {
      const err = error as { message?: string; status?: number; statusCode?: number; code?: string };
      this.logger.error(
        `Gemini generateContent failed. model=${this.modelName} status=${err?.status ?? err?.statusCode} code=${err?.code} message=${err?.message}`,
      );
      throw this.handleGeminiError(error);
    }

    let specification: DesignSpec;
    try {
      specification = JSON.parse(responseText) as DesignSpec;
    } catch {
      throw new BadGatewayException('Gemini menghasilkan JSON yang tidak valid.');
    }

    try {
      this.validateSpecification(specification);
    } catch {
      throw new BadGatewayException('Spesifikasi desain dari Gemini tidak lengkap.');
    }

    specification.dimensions = this.getDimensions(dto.aspectRatio, dto.orientation);
    return specification;
  }

  async captionFromImage(dto: CaptionFromImageDto): Promise<{
    caption: string;
    hashtags: string[];
  }> {
    const { data, contentType } = await this.fetchImageBytes(dto.imageUrl);

    const model = this.genAI.getGenerativeModel({
      model: this.modelName,
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.8,
      },
    });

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

    let responseText: string;
    try {
      const result = await model.generateContent([
        { text: systemPrompt },
        {
          inlineData: {
            mimeType: contentType,
            data: data.toString('base64'),
          },
        },
        { text: userText },
      ]);
      responseText = result.response.text();
    } catch (error) {
      const err = error as { message?: string; status?: number; statusCode?: number; code?: string };
      this.logger.error(
        `Gemini vision caption failed. model=${this.modelName} status=${err?.status ?? err?.statusCode} code=${err?.code} message=${err?.message}`,
      );
      throw this.handleGeminiError(error);
    }

    let parsed: { caption?: string; hashtags?: string[] };
    try {
      parsed = JSON.parse(responseText);
    } catch {
      throw new BadGatewayException('Gemini mengembalikan JSON tidak valid untuk caption.');
    }

    if (!parsed.caption || typeof parsed.caption !== 'string') {
      throw new BadGatewayException('Caption dari Gemini kosong.');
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

  private async fetchImageBytes(url: string): Promise<{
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
      '4:5': { width: 1080, height: 1350 },
      '9:16': { width: 1080, height: 1920 },
      '5:4': { width: 1350, height: 1080 },
      '16:9': { width: 1920, height: 1080 },
    };
    const selected = dimensions[aspectRatio ?? '1:1'] ?? dimensions['1:1'];
    const isLandscape = orientation === 'Landscape';
    let width = selected.width;
    let height = selected.height;
    if (isLandscape && width < height) [width, height] = [height, width];
    else if (!isLandscape && width > height) [width, height] = [height, width];
    return { width, height, unit: 'px' };
  }

  private handleGeminiError(error: unknown) {
    const err = error as { status?: number; statusCode?: number; code?: string };
    const status = Number(err?.status ?? err?.statusCode);
    const code = err?.code;
    if (status === 401 || status === 403) {
      return new UnauthorizedException('Autentikasi layanan Gemini gagal.');
    }
    if (status === 429) {
      return new TooManyRequestsException('Batas penggunaan Gemini tercapai. Coba lagi nanti.');
    }
    if (status === 408 || status === 504 || code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
      return new GatewayTimeoutException('Gemini tidak merespons tepat waktu.');
    }
    if (status >= 500 || code === 'ECONNRESET' || code === 'ECONNREFUSED' || code === 'ENOTFOUND') {
      return new ServiceUnavailableException('Layanan Gemini sedang tidak tersedia.');
    }
    return new BadGatewayException('Gagal memperoleh spesifikasi desain dari Gemini.');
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
