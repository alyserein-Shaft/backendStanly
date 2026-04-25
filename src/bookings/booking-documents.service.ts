import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, BookingDocument, BookingDocumentType, Role } from '@prisma/client';
import type { Express } from 'express';
import { Readable } from 'stream';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { UploadBookingDocumentDto } from './dto/upload-booking-document.dto';
import { BookingDocumentResponseDto } from './dto/booking-document-response.dto';
import { buildBookingDocumentDownloadUrl } from './utils/document-url.util';
import { SanitizedUser } from '../users/users.service';

interface DocumentStreamResult {
  document: BookingDocumentResponseDto;
  stream: Readable;
}

@Injectable()
export class BookingDocumentsService {
  public static readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async uploadDocument(
    user: SanitizedUser,
    bookingId: string,
    dto: UploadBookingDocumentDto,
    file: Express.Multer.File | undefined,
  ): Promise<BookingDocumentResponseDto> {
    if (!file) {
      throw new BadRequestException('An attachment is required.');
    }

    if (file.size > BookingDocumentsService.MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException('File exceeds the maximum allowed size of 10MB.');
    }

    const booking = await this.getBookingOrThrow(user, bookingId);

    if (dto.bookingPassengerId) {
      const passengerExists = await this.prisma.bookingPassenger.findFirst({
        where: { id: dto.bookingPassengerId, bookingId: booking.id },
        select: { id: true },
      });

      if (!passengerExists) {
        throw new BadRequestException('Passenger does not belong to this booking.');
      }
    }

    const storageResult = await this.storage.saveBookingDocument(booking.id, file);

    const documentData = {
      bookingId: booking.id,
      uploadedByUserId: user.id,
      type: dto.type ?? BookingDocumentType.OTHER,
      originalFilename: file.originalname,
      mimeType: file.mimetype || 'application/octet-stream',
      size: file.size,
      storageKey: storageResult.storageKey,
      description: dto.description,
      bookingPassengerId: dto.bookingPassengerId ?? null,
    } as Prisma.BookingDocumentUncheckedCreateInput;

    const created = await this.prisma.bookingDocument.create({
      data: documentData,
    });

    return this.toResponseDto(created);
  }

  async listDocuments(
    user: SanitizedUser,
    bookingId: string,
  ): Promise<BookingDocumentResponseDto[]> {
    await this.getBookingOrThrow(user, bookingId);

    const documents = await this.prisma.bookingDocument.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'desc' },
    });

    return documents.map((doc) => this.toResponseDto(doc));
  }

  async getDocument(
    user: SanitizedUser,
    bookingId: string,
    documentId: string,
  ): Promise<BookingDocumentResponseDto> {
    await this.getBookingOrThrow(user, bookingId);
    const document = await this.prisma.bookingDocument.findFirst({
      where: {
        id: documentId,
        bookingId,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found.');
    }

    return this.toResponseDto(document);
  }

  async getDocumentStream(
    user: SanitizedUser,
    bookingId: string,
    documentId: string,
  ): Promise<DocumentStreamResult> {
    await this.getBookingOrThrow(user, bookingId);
    const document = await this.prisma.bookingDocument.findFirst({
      where: {
        id: documentId,
        bookingId,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found.');
    }

    const exists = await this.storage.fileExists(document.storageKey);
    if (!exists) {
      throw new NotFoundException('Stored document is missing.');
    }

    const stream = this.storage.createReadStream(document.storageKey) as Readable;

    return {
      document: this.toResponseDto(document),
      stream,
    };
  }

  async deleteDocument(
    user: SanitizedUser,
    bookingId: string,
    documentId: string,
  ): Promise<BookingDocumentResponseDto> {
    await this.getBookingOrThrow(user, bookingId);
    const document = await this.prisma.bookingDocument.findFirst({
      where: {
        id: documentId,
        bookingId,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found.');
    }

    await this.prisma.bookingDocument.delete({ where: { id: document.id } });
    await this.storage.deleteFile(document.storageKey);

    return this.toResponseDto(document);
  }

  private async getBookingOrThrow(user: SanitizedUser, bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        userId: true,
      },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this booking.');
    }

    return booking;
  }

  private toResponseDto(
    document: BookingDocument & { bookingPassengerId?: string | null },
  ): BookingDocumentResponseDto {
    return {
      id: document.id,
      bookingId: document.bookingId,
      type: document.type,
      originalFilename: document.originalFilename,
      mimeType: document.mimeType,
      downloadUrl: buildBookingDocumentDownloadUrl(document.bookingId, document.id),
      size: document.size,
      description: document.description ?? null,
      createdAt: document.createdAt,
      uploadedByUserId: document.uploadedByUserId ?? null,
      bookingPassengerId: document.bookingPassengerId ?? null,
    };
  }
}
