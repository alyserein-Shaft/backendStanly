import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingStatus, BookingChannel } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationMetaDto, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { BookingSupervisorNoteDto, BookingOfflinePaymentResponseDto } from './booking-response.dto';

export class AgencyBookingReportQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: BookingStatus,
    description: 'Filter bookings by their current status.',
  })
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;

  @ApiPropertyOptional({
    description: 'Only include bookings created on or after this ISO date (UTC).',
  })
  @IsOptional()
  @IsISO8601()
  fromDate?: string;

  @ApiPropertyOptional({
    description: 'Only include bookings created on or before this ISO date (UTC).',
  })
  @IsOptional()
  @IsISO8601()
  toDate?: string;

  @ApiPropertyOptional({
    description: 'Restrict results to bookings owned by the specified agency (superadmins only).',
  })
  @IsOptional()
  @IsUUID()
  agencyId?: string;

  @ApiPropertyOptional({
    description: 'Full-text search across reference code and traveler information.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;

  @ApiPropertyOptional({
    description: 'Filter results by acquisition channel (defaults to agency portal).',
  })
  @IsOptional()
  @IsEnum(BookingChannel)
  channel?: BookingChannel = BookingChannel.AGENCY_PORTAL;

  @ApiPropertyOptional({ description: 'Include only bookings with at least the given seat count.' })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(1)
  minimumSeatCount?: number;
}

export class AgencyBookingReportRowDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  referenceCode!: string;

  @ApiProperty({ enum: BookingStatus })
  status!: BookingStatus;

  @ApiProperty()
  totalAmount!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  seatCount!: number;

  @ApiProperty({ required: false })
  travelerName?: string | null;

  @ApiProperty({ required: false })
  travelerEmail?: string | null;

  @ApiProperty({ required: false })
  travelerPhone?: string | null;

  @ApiProperty({ required: false })
  offlineReference?: string | null;

  @ApiProperty({ required: false })
  agencyNotes?: string | null;

  @ApiPropertyOptional({ type: () => BookingOfflinePaymentResponseDto })
  offline?: BookingOfflinePaymentResponseDto | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ type: BookingSupervisorNoteDto, required: false })
  latestSupervisorNote?: BookingSupervisorNoteDto | null;
}

export class AgencyBookingReportSummaryDto {
  @ApiProperty({ description: 'Total number of bookings matching the query.' })
  totalBookings!: number;

  @ApiProperty({ description: 'Total gross amount for matching bookings.' })
  totalGrossAmount!: number;

  @ApiProperty({ description: 'Sum of seat counts across matching bookings.' })
  totalSeatCount!: number;

  @ApiProperty({ description: 'Number of bookings currently pending supervisor review.' })
  pendingReviewCount!: number;

  @ApiProperty({ description: 'Number of bookings confirmed by supervisors.' })
  confirmedCount!: number;

  @ApiProperty({ description: 'Number of bookings cancelled by supervisors or the system.' })
  cancelledCount!: number;

  @ApiProperty({ description: 'Number of bookings rejected during manual review.' })
  rejectedCount!: number;
}

export class AgencyBookingReportDto {
  @ApiProperty({ type: [AgencyBookingReportRowDto] })
  data!: AgencyBookingReportRowDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;

  @ApiProperty({ type: AgencyBookingReportSummaryDto })
  summary!: AgencyBookingReportSummaryDto;
}
