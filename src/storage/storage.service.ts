import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Express } from 'express';
import { promises as fs } from 'fs';
import { createReadStream } from 'fs';
import { randomBytes } from 'crypto';
import * as path from 'path';

interface SaveResult {
  storageKey: string;
  absolutePath: string;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly rootPath: string;

  constructor(private readonly configService: ConfigService) {
    const configuredRoot = this.configService.get<string>('UPLOADS_ROOT');
    this.rootPath = configuredRoot
      ? path.resolve(configuredRoot)
      : path.resolve(process.cwd(), 'uploads');
  }

  async ensureRootAccessible(): Promise<boolean> {
    try {
      await fs.mkdir(this.rootPath, { recursive: true });
      await fs.access(this.rootPath);
      return true;
    } catch (error) {
      this.logger.error('Storage root check failed.', error as Error);
      return false;
    }
  }

  async saveBookingDocument(bookingId: string, file: Express.Multer.File): Promise<SaveResult> {
    return this.saveBookingDocumentBuffer(bookingId, {
      originalFilename: file.originalname,
      buffer: file.buffer,
    });
  }

  async saveBookingDocumentBuffer(
    bookingId: string,
    input: { originalFilename: string; buffer: Buffer },
  ): Promise<SaveResult> {
    const safeBookingId = bookingId.replace(/[^a-zA-Z0-9_-]/g, '');
    const extension = path.extname(input.originalFilename) ?? '';
    const fileName = `${Date.now()}-${randomBytes(6).toString('hex')}${extension}`;
    const relativePath = path.posix.join('booking-documents', safeBookingId, fileName);
    const absolutePath = this.toAbsolutePath(relativePath);

    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, input.buffer);

    return { storageKey: relativePath, absolutePath };
  }

  createReadStream(storageKey: string) {
    const absolutePath = this.toAbsolutePath(storageKey);
    return createReadStream(absolutePath);
  }

  async deleteFile(storageKey: string): Promise<void> {
    const absolutePath = this.toAbsolutePath(storageKey);
    try {
      await fs.unlink(absolutePath);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code !== 'ENOENT') {
        throw error;
      }
    }
  }

  async fileExists(storageKey: string): Promise<boolean> {
    const absolutePath = this.toAbsolutePath(storageKey);
    try {
      await fs.access(absolutePath);
      return true;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  private toAbsolutePath(storageKey: string): string {
    const normalizedKey = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    const absolutePath = path.resolve(this.rootPath, normalizedKey);

    if (!absolutePath.startsWith(this.rootPath)) {
      this.logger.error(`Attempted to access path outside storage root: ${absolutePath}`);
      throw new Error('Invalid storage path.');
    }

    return absolutePath;
  }
}
