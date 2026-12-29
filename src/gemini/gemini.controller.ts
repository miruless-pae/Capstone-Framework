import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { RequireFeature } from '../admin/feature-flags/feature.guard.js';
import { CaptionFromImageDto } from './dto/caption-from-image.dto.js';
import { OptimizePromptDto } from './dto/optimize-prompt.dto.js';
import { GeminiService } from './gemini.service.js';

@Controller('gemini')
export class GeminiController {
  constructor(private readonly geminiService: GeminiService) {}

  @RequireFeature('ai_image_generation')
  @Post('optimize')
  @HttpCode(HttpStatus.OK)
  async optimizePrompt(@Body() dto: OptimizePromptDto) {
    return this.geminiService.optimizePrompt(dto);
  }

  @RequireFeature('ai_caption')
  @Post('caption-from-image')
  @HttpCode(HttpStatus.OK)
  async captionFromImage(@Body() dto: CaptionFromImageDto) {
    return this.geminiService.captionFromImage(dto);
  }
}
