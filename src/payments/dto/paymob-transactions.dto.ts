import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class PaymobTransactionsQueryDto {
  @ApiPropertyOptional({
    description: 'Page number for Paymob pagination (1-indexed).',
    default: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Number of records to request per page.',
    default: 25,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 25;

  @ApiPropertyOptional({ description: 'Filter by merchant order (booking reference) identifier.' })
  @IsOptional()
  @IsString()
  merchantOrderId?: string;

  @ApiPropertyOptional({
    description: 'Filter transactions captured at or after this ISO timestamp.',
  })
  @IsOptional()
  @IsDateString()
  fromDate?: string;

  @ApiPropertyOptional({
    description: 'Filter transactions captured at or before this ISO timestamp.',
  })
  @IsOptional()
  @IsDateString()
  toDate?: string;

  @ApiPropertyOptional({
    description:
      'Filter by Paymob transaction success state ("success", "pending", "failed", etc.).',
  })
  @IsOptional()
  @IsString()
  status?: string;
}

export class PaymobTransactionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  amountCents!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  success!: boolean;

  @ApiProperty()
  pending!: boolean;

  @ApiProperty()
  isVoided!: boolean;

  @ApiProperty()
  isRefunded!: boolean;

  @ApiProperty({ nullable: true })
  orderId!: string | null;

  @ApiProperty({ nullable: true })
  merchantOrderId!: string | null;

  @ApiProperty({ nullable: true })
  integrationId!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ nullable: true })
  processedAt!: string | null;

  @ApiProperty({ nullable: true })
  sourceType!: string | null;

  @ApiProperty({ nullable: true })
  sourceMaskedPan!: string | null;
}

export class PaymobTransactionsMetaDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  count!: number;

  @ApiProperty()
  perPage!: number;

  @ApiProperty()
  currentPage!: number;

  @ApiProperty()
  totalPages!: number;
}

export class PaymobTransactionsPageDto {
  @ApiProperty({ type: [PaymobTransactionDto] })
  data!: PaymobTransactionDto[];

  @ApiProperty({ type: PaymobTransactionsMetaDto })
  meta!: PaymobTransactionsMetaDto;
}
