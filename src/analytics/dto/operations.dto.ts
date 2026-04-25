import { ApiProperty } from '@nestjs/swagger';

export class OperationsBookingQueueDto {
  @ApiProperty({ description: 'Bookings awaiting payment from customers.' })
  pendingPayment!: number;

  @ApiProperty({ description: 'Bookings where payment was submitted and awaits reconciliation.' })
  paymentSubmitted!: number;

  @ApiProperty({ description: 'Bookings currently under manual review by operations.' })
  adminReview!: number;

  @ApiProperty({ description: 'Offline or agency bookings that require manual follow-up.' })
  offlineFollowup!: number;
}

export class OperationsDocumentsQueueDto {
  @ApiProperty({ description: 'Bookings lacking required documents.' })
  missing!: number;

  @ApiProperty({ description: 'Bookings with submitted documents pending approval.' })
  awaitingReview!: number;
}

export class OperationsInvoicingQueueDto {
  @ApiProperty({ description: 'Invoices still in draft state awaiting approval.' })
  draft!: number;

  @ApiProperty({ description: 'Issued invoices awaiting payment from agencies or travelers.' })
  awaitingPayment!: number;
}

export class OperationsPaymentsQueueDto {
  @ApiProperty({ description: 'Payments that remain pending settlement.' })
  pending!: number;

  @ApiProperty({ description: 'Payments that failed and require manual intervention.' })
  failed!: number;
}

export class AnalyticsOperationsSnapshotDto {
  @ApiProperty({ type: OperationsBookingQueueDto })
  bookingQueue!: OperationsBookingQueueDto;

  @ApiProperty({ type: OperationsDocumentsQueueDto })
  documentsQueue!: OperationsDocumentsQueueDto;

  @ApiProperty({ type: OperationsInvoicingQueueDto })
  invoicingQueue!: OperationsInvoicingQueueDto;

  @ApiProperty({ type: OperationsPaymentsQueueDto })
  paymentsQueue!: OperationsPaymentsQueueDto;

  @ApiProperty({ description: 'ISO timestamp when the snapshot was generated.' })
  generatedAt!: string;
}
