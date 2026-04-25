import { ApiProperty } from '@nestjs/swagger';
import { PaymentProvider, PaymentStatus } from '@prisma/client';

export class PaymentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  bookingId!: string;

  @ApiProperty({ enum: PaymentProvider, enumName: 'PaymentProvider' })
  provider!: PaymentProvider;

  @ApiProperty({ enum: PaymentStatus, enumName: 'PaymentStatus' })
  status!: PaymentStatus;

  @ApiProperty({ description: 'Gross amount charged for the booking.', example: 549.99 })
  amount!: number;

  @ApiProperty({ description: 'Currency code in ISO 4217 format.', example: 'EGP' })
  currency!: string;

  @ApiProperty({ description: 'Hosted payment page URL for the customer.', nullable: true })
  redirectUrl!: string | null;

  @ApiProperty({
    description: 'Paymob order identifier used to resolve future webhook events.',
    nullable: true,
  })
  providerOrderId!: string | null;

  @ApiProperty({ description: 'Paymob transaction identifier when available.', nullable: true })
  providerPaymentId!: string | null;

  @ApiProperty({
    description: 'Paymob payment token required for iframe rendering.',
    nullable: true,
  })
  paymentKey!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
