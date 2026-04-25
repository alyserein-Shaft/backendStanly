import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class AnalyticsPerformanceQueryDto {
  @ApiPropertyOptional({
    description: 'Number of trailing days to include in the performance window.',
    minimum: 7,
    maximum: 180,
    default: 30,
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(7)
  @Max(180)
  days?: number;
}

export class BookingPerformanceDto {
  @ApiProperty({ description: 'Total bookings created during the window.' })
  total!: number;

  @ApiProperty({ description: 'Bookings confirmed during the window.' })
  confirmed!: number;

  @ApiProperty({ description: 'Bookings cancelled or rejected during the window.' })
  cancelled!: number;

  @ApiProperty({ description: 'Percentage of bookings confirmed (0-100).' })
  confirmedRate!: number;
}

export class PaymentPerformanceDto {
  @ApiProperty({ description: 'Total successful payments during the window.' })
  success!: number;

  @ApiProperty({ description: 'Total failed payments during the window.' })
  failed!: number;

  @ApiProperty({ description: 'Total pending payments awaiting reconciliation.' })
  pending!: number;

  @ApiProperty({ description: 'Percentage of successful payments (0-100).' })
  successRate!: number;
}

export class TopRouteDto {
  @ApiProperty({ description: 'Trip origin airport or city.' })
  origin!: string;

  @ApiProperty({ description: 'Trip destination airport or city.' })
  destination!: string;

  @ApiProperty({ description: 'Number of bookings for this route.' })
  bookings!: number;
}

export class AnalyticsPerformanceDto {
  @ApiProperty({ description: 'ISO timestamp for the start of the window.' })
  from!: string;

  @ApiProperty({ description: 'ISO timestamp for the end of the window.' })
  to!: string;

  @ApiProperty({ type: BookingPerformanceDto })
  bookings!: BookingPerformanceDto;

  @ApiProperty({ type: PaymentPerformanceDto })
  payments!: PaymentPerformanceDto;

  @ApiProperty({ type: [TopRouteDto] })
  topRoutes!: TopRouteDto[];

  @ApiProperty({ description: 'Average hours elapsed from booking creation to confirmation.' })
  averageConfirmationHours!: number;
}
