import { ApiProperty } from '@nestjs/swagger';

export class InvoiceLineItemResponseDto {
  @ApiProperty({ description: 'Line item identifier.', format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'Description of the billed item.' })
  description!: string;

  @ApiProperty({ description: 'Quantity of units billed.', example: 1 })
  quantity!: number;

  @ApiProperty({ description: 'Unit price charged for this line item.', example: 199.99 })
  unitPrice!: number;

  @ApiProperty({ description: 'Total amount charged for this line item.', example: 199.99 })
  total!: number;

  @ApiProperty({ description: 'Timestamp when this line item was recorded.' })
  createdAt!: Date;
}
