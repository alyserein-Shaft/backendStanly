import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBase64,
  IsEmail,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { BookingDocumentType, PassengerType } from '@prisma/client';

export const OFFLINE_PAYMENT_METHODS = ['VISA', 'CASH', 'VODAFONE_CASH', 'INSTAPAY'] as const;

export class OfflineBookingPaymentDto {
  @ApiProperty({ example: 265454, description: 'Amount already collected offline from the traveler.' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  paidAmount!: number;

  @ApiProperty({ example: 545, description: 'Remaining balance to be collected for this booking.' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  remainingAmount!: number;

  @ApiProperty({
    example: 'VISA',
    description: 'Offline payment instrument leveraged to capture funds.',
    enum: OFFLINE_PAYMENT_METHODS,
  })
  @IsString()
  @IsIn(OFFLINE_PAYMENT_METHODS)
  paymentMethod!: typeof OFFLINE_PAYMENT_METHODS[number];
}

export class CreateBookingPassengerFileDto {
  @ApiPropertyOptional({ enum: BookingDocumentType, default: BookingDocumentType.OTHER })
  @IsOptional()
  @IsEnum(BookingDocumentType)
  type?: BookingDocumentType;

  @ApiProperty({ description: 'Original filename supplied by the traveler.' })
  @IsString()
  @MaxLength(255)
  originalFilename!: string;

  @ApiProperty({ description: 'MIME type reported by the client application.', example: 'image/jpeg' })
  @IsString()
  @MaxLength(120)
  mimeType!: string;

  @ApiProperty({ description: 'Base64 encoded file contents (10MB per file limit).' })
  @IsString()
  @IsBase64()
  base64Content!: string;

  @ApiPropertyOptional({ description: 'Optional note describing the attachment.' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  description?: string;
}

export class CreateBookingPassengerDto {
  @ApiPropertyOptional({
    enum: ['ADULT', 'CHILD', 'CHILDREN', 'INFANT'],
    default: PassengerType.ADULT,
  })
  @IsOptional()
  @IsString()
  @IsIn(['ADULT', 'CHILD', 'CHILDREN', 'INFANT'])
  type?: PassengerType | 'CHILDREN';

  @ApiProperty({ description: 'Full name of the passenger as provided by the traveler.' })
  @IsString()
  @MaxLength(160)
  name!: string;

  @ApiProperty({ description: 'Travel or national ID number presented for the journey.' })
  @IsString()
  @MaxLength(60)
  passportNumberOrIdNumber!: string;

  @ApiPropertyOptional({
    type: [CreateBookingPassengerFileDto],
    description: 'Files uploaded inline for this passenger (images, passports, visas, etc.).',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateBookingPassengerFileDto)
  files?: CreateBookingPassengerFileDto[];
}

export class CreateBookingDto {
  travelerName: string;
  travelerEmail?: string;
  travelerPhone?: string;
  @ApiProperty({ description: 'Identifier of the trip being booked.', format: 'uuid' })
  @IsUUID()
  tripId!: string;

  @ApiProperty({
    type: [String],
    description: 'Collection of trip seat identifiers being reserved.',
    example: ['4d0b2d1b-55da-46a6-a1a9-7d0612088372'],
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID(undefined, { each: true })
  seatIds!: string[];

  @ApiProperty({
    type: [CreateBookingPassengerDto],
    description:
      'Manifest of travelers for this booking. Include one entry per seat plus optional infants without assigned seats.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateBookingPassengerDto)
  passengers!: CreateBookingPassengerDto[];

  @ApiPropertyOptional({
    description:
      'Optional offline payment breakdown (only honored for agency or superadmin initiated bookings).',
    type: () => OfflineBookingPaymentDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => OfflineBookingPaymentDto)
  offline?: OfflineBookingPaymentDto;
}
