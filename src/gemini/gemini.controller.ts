import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { CaptionFromImageDto } from './dto/caption-from-image.dto.js';
import { OptimizePromptDto } from './dto/optimize-prompt.dto.js';
import { GeminiService } from './gemini.service.js';

@Controller('gemini')
export class GeminiController {
  constructor(private readonly geminiService: GeminiService) {}

  @Post('optimize')
  @HttpCode(HttpStatus.OK)
  async optimizePrompt(@Body() dto: OptimizePromptDto) {
    return this.geminiService.optimizePrompt(dto);
  }

  @Post('caption-from-image')
  @HttpCode(HttpStatus.OK)
  async captionFromImage(@Body() dto: CaptionFromImageDto) {
    return this.geminiService.captionFromImage(dto);
  }
}
