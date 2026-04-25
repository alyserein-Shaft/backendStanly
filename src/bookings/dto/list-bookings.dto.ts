import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingChannel, BookingStatus } from '@prisma/client';
import {
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import { PaginationMetaDto, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { BookingResponseDto } from './booking-response.dto';

export class ListBookingsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: BookingStatus, description: 'Filter bookings by workflow status.' })
  @IsOptional()
  @IsEnum(BookingStatus, { message: 'status must be a valid BookingStatus enum value.' })
  status?: BookingStatus;

  @ApiPropertyOptional({
    enum: BookingChannel,
    description: 'Filter bookings by acquisition channel.',
  })
  @IsOptional()
  @IsEnum(BookingChannel, { message: 'channel must be a valid BookingChannel enum value.' })
  channel?: BookingChannel;

  @ApiPropertyOptional({ description: 'Filter bookings that contain the provided reference code.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  reference?: string;

  @ApiPropertyOptional({ description: 'Traveler email address to filter by (operations only).' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  travelerEmail?: string;

  @ApiPropertyOptional({ description: 'Traveler phone number substring to filter by.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  travelerPhone?: string;

  @ApiPropertyOptional({ description: 'Traveler name substring to filter by.' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  travelerName?: string;

  @ApiPropertyOptional({
    description: 'Only include bookings created on or after this ISO date.',
    example: '2025-09-01',
  })
  @IsOptional()
  @IsISO8601({ strict: false }, { message: 'fromDate must be a valid ISO 8601 date string.' })
  fromDate?: string;

  @ApiPropertyOptional({
    description: 'Only include bookings created on or before this ISO date.',
    example: '2025-09-30',
  })
  @IsOptional()
  @IsISO8601({ strict: false }, { message: 'toDate must be a valid ISO 8601 date string.' })
  toDate?: string;

  @ApiPropertyOptional({
    description:
      'Restrict results to agency bookings created by the provided user identifier (superadmins only).',
  })
  @IsOptional()
  @IsUUID()
  agencyId?: string;

  @ApiPropertyOptional({
    description:
      'Full-text search across reference code, traveler name, traveler email, and traveler phone (superadmins only).',
    minLength: 2,
    maxLength: 160,
  })
  @IsOptional()
  @IsString()
  @Length(2, 160)
  search?: string;
}

export class BookingStatusCountDto {
  @ApiProperty({ enum: BookingStatus })
  status!: BookingStatus;

  @ApiProperty({ description: 'Number of bookings currently in this status.' })
  count!: number;
}

export class BookingsSummaryDto {
  @ApiProperty({ type: [BookingStatusCountDto] })
  statusCounts!: BookingStatusCountDto[];
}

export class BookingsPageDto {
  @ApiProperty({ type: [BookingResponseDto] })
  data!: BookingResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;

  @ApiProperty({ type: BookingsSummaryDto, required: false })
  summary?: BookingsSummaryDto;
}
