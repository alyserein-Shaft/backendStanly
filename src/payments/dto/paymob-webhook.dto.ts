import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class PaymobWebhookOrderDto {
  @ApiProperty({ description: 'Paymob order identifier.' })
  @IsNumber()
  id!: number;

  @ApiProperty({ description: 'Merchant order identifier (booking reference).', required: false })
  @IsOptional()
  @IsString()
  merchant_order_id?: string;
}

class PaymobWebhookSourceDataDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  pan?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  sub_type?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  type?: string;
}

export class PaymobWebhookObjectDto {
  @ApiProperty()
  @IsNumber()
  id!: number;

  @ApiProperty()
  @IsString()
  amount_cents!: string;

  @ApiProperty()
  @IsString()
  created_at!: string;

  @ApiProperty()
  @IsString()
  currency!: string;

  @ApiProperty()
  @IsBoolean()
  error_occured!: boolean;

  @ApiProperty()
  @IsBoolean()
  has_parent_transaction!: boolean;

  @ApiProperty()
  @IsNumber()
  integration_id!: number;

  @ApiProperty()
  @IsBoolean()
  is_3d_secure!: boolean;

  @ApiProperty()
  @IsBoolean()
  is_auth!: boolean;

  @ApiProperty()
  @IsBoolean()
  is_capture!: boolean;

  @ApiProperty()
  @IsBoolean()
  is_refunded!: boolean;

  @ApiProperty()
  @IsBoolean()
  is_standalone_payment!: boolean;

  @ApiProperty()
  @IsBoolean()
  is_voided!: boolean;

  @ApiProperty()
  @IsBoolean()
  pending!: boolean;

  @ApiProperty()
  @IsBoolean()
  success!: boolean;

  @ApiProperty({ type: () => PaymobWebhookOrderDto })
  @ValidateNested()
  @Type(() => PaymobWebhookOrderDto)
  order!: PaymobWebhookOrderDto;

  @ApiProperty()
  @IsString()
  owner!: string;

  @ApiProperty({ type: () => PaymobWebhookSourceDataDto, required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymobWebhookSourceDataDto)
  source_data?: PaymobWebhookSourceDataDto;
}

export class PaymobWebhookDto {
  @ApiProperty()
  @IsString()
  type!: string;

  @ApiProperty({ type: () => PaymobWebhookObjectDto })
  @IsObject()
  @ValidateNested()
  @Type(() => PaymobWebhookObjectDto)
  obj!: PaymobWebhookObjectDto;
}
