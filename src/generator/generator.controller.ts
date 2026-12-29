import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { IsString, IsUUID } from 'class-validator';
import type { Response } from 'express';
import { RequireFeature } from '../admin/feature-flags/feature.guard.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { DesignHistoryQueryDto } from './dto/design-history-query.dto.js';
import { GenerateDesignDto } from './dto/generate-design.dto.js';
import { GeneratorService } from './generator.service.js';

class SaveToLibraryDto {
  @IsString()
  @IsUUID()
  brandId: string;
}

@Controller('generator')
export class GeneratorController {
  constructor(private readonly generatorService: GeneratorService) {}

  @RequireFeature('ai_image_generation')
  @Post()
  generate(@CurrentUser() user: AuthUser, @Body() dto: GenerateDesignDto) {
    return this.generatorService.generate(user.id, dto);
  }

  @Get('history')
  getDesignHistory(@CurrentUser() user: AuthUser, @Query() query: DesignHistoryQueryDto) {
    return this.generatorService.getDesignHistory(user.id, query);
  }

  @Get('history/:jobId')
  getDesignDetail(@CurrentUser() user: AuthUser, @Param('jobId') jobId: string) {
    return this.generatorService.getDesignDetail(user.id, jobId);
  }

  // Export PNG mengirim buffer binary; interceptor transform tidak diterapkan karena res.send() bypass handler.
  @Get(':jobId/export/png')
  async exportDesignPng(
    @CurrentUser() user: AuthUser,
    @Param('jobId') jobId: string,
    @Res() res: Response,
  ) {
    const result = await this.generatorService.exportDesignPng(user.id, jobId);
    res.set({
      'Content-Type': result.contentType,
      'Content-Disposition': `attachment; filename="${result.filename}"`,
      'Content-Length': result.buffer.length,
    });
    return res.send(result.buffer);
  }

  @Post(':jobId/save-to-library')
  async saveToLibrary(
    @CurrentUser() user: AuthUser,
    @Param('jobId') jobId: string,
    @Body() dto: SaveToLibraryDto,
  ) {
    return this.generatorService.saveToLibrary(user.id, jobId, dto.brandId);
  }

  @Get(':jobId')
  getJobStatus(@CurrentUser() user: AuthUser, @Param('jobId') jobId: string) {
    return this.generatorService.getJobStatus(user.id, jobId);
  }
}
