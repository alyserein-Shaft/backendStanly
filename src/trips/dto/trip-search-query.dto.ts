import { ApiPropertyOptional } from '@nestjs/swagger';
import { TripDirection } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsDateString,
  Min,
} from 'class-validator';

const trimValue = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
};

export class TripSearchQueryDto {
  @ApiPropertyOptional({ description: 'Origin city or IATA code filter', example: 'Cairo' })
  @IsOptional()
  @IsString()
  @Transform(({ value }) => trimValue(value))
  from?: string;

  @ApiPropertyOptional({ description: 'Destination city or IATA code filter', example: 'Dubai' })
  @IsOptional()
  @IsString()
  @Transform(({ value }) => trimValue(value))
  to?: string;

  @ApiPropertyOptional({ description: 'Airline name filter', example: 'SkyWays' })
  @IsOptional()
  @IsString()
  @Transform(({ value }) => trimValue(value))
  airline?: string;

  @ApiPropertyOptional({ description: 'Trip direction filter', enum: TripDirection })
  @IsOptional()
  @IsEnum(TripDirection)
  direction?: TripDirection;

  @ApiPropertyOptional({
    description: 'Departure time starting from (ISO 8601)',
    example: '2025-10-01T00:00:00Z',
  })
  @IsOptional()
  @IsDateString()
  departureFrom?: string;

  @ApiPropertyOptional({
    description: 'Departure time up to (ISO 8601)',
    example: '2025-10-02T23:59:59Z',
  })
  @IsOptional()
  @IsDateString()
  departureTo?: string;

  @ApiPropertyOptional({
    description: 'Arrival time starting from (ISO 8601)',
    example: '2025-10-01T08:00:00Z',
  })
  @IsOptional()
  @IsDateString()
  arrivalFrom?: string;

  @ApiPropertyOptional({
    description: 'Arrival time up to (ISO 8601)',
    example: '2025-10-03T23:59:59Z',
  })
  @IsOptional()
  @IsDateString()
  arrivalTo?: string;

  @ApiPropertyOptional({ description: 'Minimum base price filter', example: 150 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({ description: 'Maximum base price filter', example: 400 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({ description: 'Minimum number of available seats', example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minAvailableSeats?: number;

  @ApiPropertyOptional({ description: 'Limit results to this many records', example: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  limit?: number;

  @ApiPropertyOptional({ description: 'Skip this many results for pagination', example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}
