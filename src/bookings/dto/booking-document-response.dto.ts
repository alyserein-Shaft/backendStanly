import { ApiProperty } from '@nestjs/swagger';
import { BookingDocumentType } from '@prisma/client';

export class BookingDocumentResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ description: 'Identifier for the parent booking.' })
  bookingId!: string;

  @ApiProperty({ enum: BookingDocumentType })
  type!: BookingDocumentType;

  @ApiProperty()
  originalFilename!: string;

  @ApiProperty()
  mimeType!: string;

  @ApiProperty({ description: 'Relative URL that streams the stored file.' })
  downloadUrl!: string;

  @ApiProperty({ description: 'Size of the file in bytes.' })
  size!: number;

  @ApiProperty({ required: false })
  description?: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  uploadedByUserId!: string | null;

  @ApiProperty({ required: false, description: 'Linked passenger identifier when applicable.' })
  bookingPassengerId?: string | null;
}
