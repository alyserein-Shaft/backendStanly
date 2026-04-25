import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingDocumentType } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class UploadBookingDocumentDto {
  @ApiProperty({ enum: BookingDocumentType, default: BookingDocumentType.OTHER })
  @IsEnum(BookingDocumentType)
  type: BookingDocumentType = BookingDocumentType.OTHER;

  @ApiProperty({
    required: false,
    maxLength: 250,
    description: 'Optional context explaining why the document was uploaded.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  description?: string;

  @ApiPropertyOptional({ description: 'Link the upload to a specific passenger manifest record.' })
  @IsOptional()
  @IsUUID()
  bookingPassengerId?: string;
}
