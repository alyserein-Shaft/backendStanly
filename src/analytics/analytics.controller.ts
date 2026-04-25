import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { AnalyticsService } from './analytics.service';
import { AnalyticsOverviewDto, AnalyticsOverviewQueryDto } from './dto/overview.dto';
import { AnalyticsOperationsSnapshotDto } from './dto/operations.dto';
import { AnalyticsPerformanceDto, AnalyticsPerformanceQueryDto } from './dto/performance.dto';
import {
  AnalyticsAgencyPerformanceDto,
  AnalyticsAgencyPerformanceQueryDto,
} from './dto/agency-performance.dto';
import { AnalyticsForecastDto, AnalyticsForecastQueryDto } from './dto/forecast.dto';

@ApiTags('analytics')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('overview')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Operations dashboard metrics for bookings and revenue.',
    description:
      'Provides aggregated booking counts, channel breakdowns, and revenue trends for the requested timeframe. ' +
      'Intended for internal dashboards and business intelligence tooling.',
  })
  @ApiOkResponse({ type: AnalyticsOverviewDto })
  async getOverview(@Query() query: AnalyticsOverviewQueryDto): Promise<AnalyticsOverviewDto> {
    const days = query.days ?? 7;
    return this.analyticsService.getOverview(days);
  }

  @Get('operations')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Operations workload snapshot.',
    description:
      'Aggregates the current booking, document, invoicing, and payment queues that require manual action.',
  })
  @ApiOkResponse({ type: AnalyticsOperationsSnapshotDto })
  async getOperationsSnapshot(): Promise<AnalyticsOperationsSnapshotDto> {
    return this.analyticsService.getOperationsSnapshot();
  }

  @Get('performance')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Performance KPIs for bookings and payments.',
    description:
      'Returns confirmation rates, payment throughput, and top-performing routes for the requested timeframe.',
  })
  @ApiOkResponse({ type: AnalyticsPerformanceDto })
  async getPerformance(
    @Query() query: AnalyticsPerformanceQueryDto,
  ): Promise<AnalyticsPerformanceDto> {
    const days = query.days ?? 30;
    return this.analyticsService.getPerformance(days);
  }

  @Get('agencies')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Agency performance leaderboard.',
    description:
      'Ranks agency partners by booking activity, confirmations, and revenue contribution over the requested timeframe.',
  })
  @ApiOkResponse({ type: AnalyticsAgencyPerformanceDto })
  async getAgencyPerformance(
    @Query() query: AnalyticsAgencyPerformanceQueryDto,
  ): Promise<AnalyticsAgencyPerformanceDto> {
    const days = query.days ?? 30;
    return this.analyticsService.getAgencyPerformance(days);
  }

  @Get('forecast')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Booking and revenue forecast.',
    description:
      'Projects near-term bookings and revenue using historical averages. Provides both historical context and forward-looking estimates.',
  })
  @ApiOkResponse({ type: AnalyticsForecastDto })
  async getForecast(@Query() query: AnalyticsForecastQueryDto): Promise<AnalyticsForecastDto> {
    const windowDays = query.windowDays ?? 30;
    const forecastDays = query.forecastDays ?? 14;
    return this.analyticsService.getForecast(windowDays, forecastDays);
  }
}
