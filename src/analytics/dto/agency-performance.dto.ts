import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class AnalyticsAgencyPerformanceQueryDto {
  @ApiPropertyOptional({
    description: 'Number of trailing days to evaluate agency performance.',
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

export class AgencyPerformanceDto {
  @ApiProperty({ description: 'Agency unique identifier.' })
  agencyId!: string;

  @ApiProperty({ description: 'Agency display name.' })
  agencyName!: string;

  @ApiProperty({ description: 'Total bookings made by the agency within the window.' })
  bookingCount!: number;

  @ApiProperty({ description: 'Bookings confirmed during the window.' })
  confirmedCount!: number;

  @ApiProperty({ description: 'Bookings cancelled or rejected during the window.' })
  cancelledCount!: number;

  @ApiProperty({ description: 'Percentage of bookings confirmed (0-100).' })
  confirmationRate!: number;

  @ApiProperty({ description: 'Gross revenue of bookings created by the agency.' })
  totalRevenue!: number;
}

export class AnalyticsAgencyPerformanceDto {
  @ApiProperty({ description: 'ISO timestamp for the start of the evaluation window.' })
  from!: string;

  @ApiProperty({ description: 'ISO timestamp for the end of the evaluation window.' })
  to!: string;

  @ApiProperty({ type: [AgencyPerformanceDto] })
  agencies!: AgencyPerformanceDto[];
}
