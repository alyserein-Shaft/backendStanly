import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Response } from 'express';
import type { Express } from 'express';
import { memoryStorage } from 'multer';
import { StreamableFile } from '@nestjs/common';
import { BookingDocumentsService } from './booking-documents.service';
import { UploadBookingDocumentDto } from './dto/upload-booking-document.dto';
import { BookingDocumentResponseDto } from './dto/booking-document-response.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SanitizedUser } from '../users/users.service';
import { FileInterceptor } from '@nestjs/platform-express';

const MAX_UPLOAD_SIZE_BYTES = BookingDocumentsService.MAX_FILE_SIZE_BYTES;

@ApiTags('booking-documents')
@ApiBearerAuth()
@Controller('bookings/:bookingId/documents')
export class BookingDocumentsController {
  constructor(private readonly bookingDocumentsService: BookingDocumentsService) {}

  @Post()
  @ApiOperation({
    summary: 'Upload a supporting document for the booking.',
    description:
      'Attaches artifacts such as passports or visas to assist manual review. Invoke after creating the booking but before submitting for admin verification.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['GOVERNMENT_ID', 'PASSPORT', 'VISA', 'OTHER'],
          default: 'OTHER',
        },
        description: { type: 'string' },
        bookingPassengerId: {
          type: 'string',
          format: 'uuid',
          description: 'Optional passenger identifier to associate the document with.',
        },
        file: { type: 'string', format: 'binary' },
      },
      required: ['file'],
    },
  })
  @ApiOkResponse({ type: BookingDocumentResponseDto })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
    }),
  )
  async upload(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: UploadBookingDocumentDto,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<BookingDocumentResponseDto> {
    return this.bookingDocumentsService.uploadDocument(user, bookingId, dto, file);
  }

  @Get()
  @ApiOperation({
    summary: 'List documents attached to the booking.',
    description:
      'Returns the metadata for every uploaded artifact so clients can present download links or request additional files.',
  })
  @ApiOkResponse({ type: [BookingDocumentResponseDto] })
  list(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ): Promise<BookingDocumentResponseDto[]> {
    return this.bookingDocumentsService.listDocuments(user, bookingId);
  }

  @Get(':documentId')
  @ApiOperation({
    summary: 'Fetch a single document metadata entry.',
    description:
      'Retrieve metadata for a specific upload, including type, file name, and size—useful for preview dialogs before downloading.',
  })
  @ApiOkResponse({ type: BookingDocumentResponseDto })
  getById(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ): Promise<BookingDocumentResponseDto> {
    return this.bookingDocumentsService.getDocument(user, bookingId, documentId);
  }

  @Get(':documentId/download')
  @ApiOperation({
    summary: 'Download the original uploaded document.',
    description:
      'Streams the stored file back to the client. Triggered when admins or travelers need the original artifact for review.',
  })
  async download(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { document, stream } = await this.bookingDocumentsService.getDocumentStream(
      user,
      bookingId,
      documentId,
    );

    res.set({
      'Content-Type': document.mimeType,
      'Content-Disposition': `attachment; filename="${document.originalFilename}"`,
    });

    return new StreamableFile(stream);
  }

  @Delete(':documentId')
  @ApiOperation({
    summary: 'Remove an uploaded document.',
    description:
      'Deletes both the metadata record and the stored binary, typically after replacing an outdated or incorrect upload.',
  })
  @ApiOkResponse({ type: BookingDocumentResponseDto })
  delete(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ): Promise<BookingDocumentResponseDto> {
    return this.bookingDocumentsService.deleteDocument(user, bookingId, documentId);
  }
}
