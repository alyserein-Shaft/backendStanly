import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class AnalyticsForecastQueryDto {
  @ApiPropertyOptional({
    description: 'Number of trailing days to analyze for historical performance.',
    minimum: 7,
    maximum: 90,
    default: 30,
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(7)
  @Max(90)
  windowDays?: number;

  @ApiPropertyOptional({
    description: 'Number of future days to forecast.',
    minimum: 1,
    maximum: 30,
    default: 14,
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(1)
  @Max(30)
  forecastDays?: number;
}

export class ForecastHistoryPointDto {
  @ApiProperty({ description: 'UTC date (YYYY-MM-DD) for the historical bucket.' })
  date!: string;

  @ApiProperty({ description: 'Total bookings created on this day.' })
  bookings!: number;

  @ApiProperty({ description: 'Total successful revenue recorded on this day.' })
  revenue!: number;
}

export class ForecastPredictionPointDto {
  @ApiProperty({ description: 'UTC date (YYYY-MM-DD) for the forecasted bucket.' })
  date!: string;

  @ApiProperty({ description: 'Projected bookings for the day.' })
  bookings!: number;

  @ApiProperty({ description: 'Projected revenue for the day.' })
  revenue!: number;
}

export class AnalyticsForecastDto {
  @ApiProperty({ description: 'ISO timestamp representing the start of the historical window.' })
  from!: string;

  @ApiProperty({ description: 'ISO timestamp representing the end of the historical window.' })
  to!: string;

  @ApiProperty({ description: 'ISO timestamp when the forecast was generated.' })
  generatedAt!: string;

  @ApiProperty({ type: [ForecastHistoryPointDto] })
  history!: ForecastHistoryPointDto[];

  @ApiProperty({ type: [ForecastPredictionPointDto] })
  forecast!: ForecastPredictionPointDto[];
}
