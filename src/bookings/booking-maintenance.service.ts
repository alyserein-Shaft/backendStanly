import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { BookingStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BookingsService } from './bookings.service';

@Injectable()
export class BookingMaintenanceService {
  private readonly logger = new Logger(BookingMaintenanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookingsService: BookingsService,
    private readonly configService: ConfigService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async handleCron(): Promise<void> {
    const expired = await this.expireStaleBookings();
    if (expired > 0) {
      this.logger.log(
        `Automatically cancelled ${expired} pending bookings due to payment timeout.`,
      );
    }
  }

  async expireStaleBookings(referenceDate: Date = new Date()): Promise<number> {
    const ttlMinutes = this.getPendingTtlMinutes();
    if (ttlMinutes <= 0) {
      return 0;
    }

    const cutoff = new Date(referenceDate.getTime() - ttlMinutes * 60 * 1000);

    const staleBookings = await this.prisma.booking.findMany({
      where: {
        status: BookingStatus.PENDING_PAYMENT,
        createdAt: { lt: cutoff },
      },
      select: { id: true },
    });

    let expiredCount = 0;
    for (const booking of staleBookings) {
      const expired = await this.bookingsService.expirePendingBooking(
        booking.id,
        `Booking automatically cancelled after ${ttlMinutes} minutes without payment.`,
      );
      if (expired) {
        expiredCount += 1;
      }
    }

    return expiredCount;
  }

  private getPendingTtlMinutes(): number {
    const fallback = 120;
    const raw = this.configService.get<string | number | undefined>('BOOKING_PENDING_TTL_MINUTES');

    if (raw === undefined || raw === null || raw === '') {
      return fallback;
    }

    const parsed = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(parsed)) {
      return fallback;
    }

    if (parsed <= 0) {
      return 0;
    }

    return Math.floor(parsed);
  }
}
