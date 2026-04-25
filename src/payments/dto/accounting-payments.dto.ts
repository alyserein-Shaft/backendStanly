import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentProvider, PaymentStatus } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class AccountingPaymentsQueryDto {
  @ApiPropertyOptional({
    enum: PaymentProvider,
    description: 'Restrict results to a specific payment provider.',
  })
  @IsOptional()
  @IsEnum(PaymentProvider)
  provider?: PaymentProvider;

  @ApiPropertyOptional({
    enum: PaymentStatus,
    description: 'Filter payments by their current status.',
  })
  @IsOptional()
  @IsEnum(PaymentStatus)
  status?: PaymentStatus;

  @ApiPropertyOptional({
    description: 'Only include payments created on or after this ISO timestamp.',
  })
  @IsOptional()
  @IsDateString()
  fromCreatedAt?: string;

  @ApiPropertyOptional({
    description: 'Only include payments created on or before this ISO timestamp.',
  })
  @IsOptional()
  @IsDateString()
  toCreatedAt?: string;

  @ApiPropertyOptional({
    description: 'Search by booking reference code (case-insensitive partial match).',
  })
  @IsOptional()
  @IsString()
  bookingReference?: string;

  @ApiPropertyOptional({
    description: 'Filter by traveler email (case-insensitive partial match).',
  })
  @IsOptional()
  @IsString()
  travelerEmail?: string;

  @ApiPropertyOptional({
    description: 'Restrict payments to those captured by the specified agency (superadmin only).',
  })
  @IsOptional()
  @IsUUID()
  agencyId?: string;

  @ApiPropertyOptional({
    description: 'Only include payments with an amount greater than or equal to this value.',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsNumber()
  @Min(0)
  minAmount?: number;

  @ApiPropertyOptional({
    description: 'Only include payments with an amount less than or equal to this value.',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsNumber()
  @Min(0)
  maxAmount?: number;

  @ApiPropertyOptional({ description: 'Page number for pagination (1-indexed).', default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Number of items per page.',
    default: 25,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 25;
}

export class AccountingPaymentDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  bookingId!: string;

  @ApiProperty()
  bookingReference!: string;

  @ApiProperty({ enum: PaymentProvider })
  provider!: PaymentProvider;

  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiProperty()
  amount!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  travelerName!: string | null;

  @ApiProperty()
  travelerEmail!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ nullable: true })
  redirectUrl!: string | null;

  @ApiProperty({ nullable: true })
  providerOrderId!: string | null;

  @ApiProperty({ nullable: true })
  providerPaymentId!: string | null;

  @ApiProperty({ description: 'Primary trip segment this payment is associated with.' })
  tripSummary!: {
    airlineName: string;
    origin: string;
    destination: string;
    departureTime: Date;
    arrivalTime: Date;
    infantPrice: number;
  } | null;
}

export class AccountingPaymentDetailDto extends AccountingPaymentDto {
  @ApiProperty({
    description: 'Raw provider payload captured during webhook or session creation.',
    nullable: true,
  })
  rawResponse!: Record<string, unknown> | null;
}

export class AccountingPaymentsPageMetaDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;

  @ApiProperty()
  totalPages!: number;
}

export class AccountingPaymentsPageDto {
  @ApiProperty({ type: [AccountingPaymentDto] })
  data!: AccountingPaymentDto[];

  @ApiProperty({ type: AccountingPaymentsPageMetaDto })
  meta!: AccountingPaymentsPageMetaDto;
}
