import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingChannel } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class AnalyticsOverviewQueryDto {
  @ApiPropertyOptional({
    description: 'Number of days to include in the trend window.',
    minimum: 1,
    maximum: 90,
    default: 7,
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

export class DateRangeDto {
  @ApiProperty()
  from!: string;

  @ApiProperty()
  to!: string;
}

export class BookingTotalsDto {
  @ApiProperty({ description: 'Total number of bookings in the system.' })
  total!: number;

  @ApiProperty({ description: 'Bookings awaiting payment or manual review.' })
  active!: number;

  @ApiProperty({ description: 'Bookings confirmed by operations or system automation.' })
  confirmed!: number;

  @ApiProperty({ description: 'Bookings cancelled or rejected.' })
  cancelled!: number;
}

export class BookingChannelBreakdownDto {
  @ApiProperty({ enum: BookingChannel })
  channel!: BookingChannel;

  @ApiProperty()
  count!: number;
}

export class BookingTrendPointDto {
  @ApiProperty({ description: 'UTC date (YYYY-MM-DD) representing the bucket.' })
  date!: string;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  confirmed!: number;

  @ApiProperty()
  cancelled!: number;
}

export class RevenueTotalDto {
  @ApiProperty()
  currency!: string;

  @ApiProperty({ description: 'Sum of successful payments in the specified currency.' })
  amount!: number;
}

export class RevenueTrendPointDto {
  @ApiProperty({ description: 'UTC date (YYYY-MM-DD) representing the bucket.' })
  date!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  amount!: number;
}

export class AnalyticsOverviewDto {
  @ApiProperty({ type: DateRangeDto })
  range!: DateRangeDto;

  @ApiProperty({ type: BookingTotalsDto })
  bookingTotals!: BookingTotalsDto;

  @ApiProperty({ type: [BookingChannelBreakdownDto] })
  channelBreakdown!: BookingChannelBreakdownDto[];

  @ApiProperty({ type: [BookingTrendPointDto] })
  bookingTrend!: BookingTrendPointDto[];

  @ApiProperty({ type: [RevenueTotalDto] })
  revenueTotals!: RevenueTotalDto[];

  @ApiProperty({ type: [RevenueTrendPointDto] })
  revenueTrend!: RevenueTrendPointDto[];
}
