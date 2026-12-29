import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { InsightsService } from './insights.service.js';
import { InsightsSyncService } from './insights-sync.service.js';
import { OverviewQueryDto, PerformanceQueryDto } from './dto/insights-query.dto.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';

@Controller('brands/:brandId/insights')
export class InsightsController {
  constructor(
    private readonly insightsService: InsightsService,
    private readonly insightsSync: InsightsSyncService,
  ) {}

  // Kinerja posting yang tayang dalam N hari terakhir (layar Wawasan di aplikasi)
  @Get('performance')
  performance(
    @CurrentUser() user: AuthUser,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() query: PerformanceQueryDto,
  ) {
    return this.insightsService.performance(brandId, user.id, query);
  }

  // Tarik data terbaru dari platform; paling sering sekali per 5 menit per brand
  @Post('sync')
  @HttpCode(HttpStatus.OK)
  sync(@CurrentUser() user: AuthUser, @Param('brandId', ParseUUIDPipe) brandId: string) {
    return this.insightsSync.syncOwned(brandId, user.id);
  }

  @Get('overview')
  overview(
    @CurrentUser() user: AuthUser,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() query: OverviewQueryDto,
  ) {
    return this.insightsService.overview(brandId, user.id, query);
  }
}
