import { ApiProperty } from '@nestjs/swagger';
import { InvoiceStatus } from '@prisma/client';
import { InvoiceLineItemResponseDto } from './invoice-line-item-response.dto';

export class InvoiceResponseDto {
  @ApiProperty({ description: 'Invoice identifier.', format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'Associated booking identifier.', format: 'uuid' })
  bookingId!: string;

  @ApiProperty({ description: 'Human-friendly invoice number.', example: 'INV-ABC123' })
  invoiceNumber!: string;

  @ApiProperty({ description: 'Timestamp when the invoice was issued.' })
  issueDate!: Date;

  @ApiProperty({ description: 'Due date for payment if applicable.', nullable: true })
  dueDate!: Date | null;

  @ApiProperty({ description: 'Subtotal amount before taxes.', example: 499.99 })
  subtotal!: number;

  @ApiProperty({ description: 'Tax amount applied to the invoice.', example: 24.99 })
  tax!: number;

  @ApiProperty({ description: 'Total amount payable.', example: 524.98 })
  total!: number;

  @ApiProperty({ description: 'Currency code in ISO 4217 format.', example: 'USD' })
  currency!: string;

  @ApiProperty({ enum: InvoiceStatus, enumName: 'InvoiceStatus' })
  status!: InvoiceStatus;

  @ApiProperty({ description: 'Optional notes for the invoice.', nullable: true })
  notes!: string | null;

  @ApiProperty({ description: 'Creation timestamp.' })
  createdAt!: Date;

  @ApiProperty({ description: 'Last updated timestamp.' })
  updatedAt!: Date;

  @ApiProperty({ type: () => [InvoiceLineItemResponseDto] })
  lineItems!: InvoiceLineItemResponseDto[];
}
