import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BookingStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BookingsService } from './bookings.service';
import { MetricsService } from '../monitoring/metrics.service';

@Injectable()
export class BookingReconciliationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingReconciliationService.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly bookingsService: BookingsService,
    private readonly metrics: MetricsService,
  ) {}

  onModuleInit(): void {
    const enabled = this.configService.get<string>('RECONCILIATION_ENABLED', 'true');

    if (enabled?.toLowerCase() !== 'true') {
      this.logger.log('Booking reconciliation is disabled.');
      return;
    }

    const fallbackInterval = 5 * 60 * 1000;
    const configuredInterval = Number(
      this.configService.get<string>('RECONCILIATION_INTERVAL_MS') ?? fallbackInterval,
    );
    const intervalMs =
      Number.isFinite(configuredInterval) && configuredInterval > 0
        ? configuredInterval
        : fallbackInterval;

    this.logger.log(`Starting booking reconciliation every ${intervalMs}ms.`);
    this.timer = setInterval(() => {
      if (this.isRunning) {
        this.metrics.recordJobSkipped('booking_reconciliation');
        this.logger.warn(
          'Skipping booking reconciliation run because a previous run is still in progress.',
        );
        return;
      }

      this.isRunning = true;
      const stopTimer = this.metrics.startJobTimer('booking_reconciliation');

      void this.reconcileStaleBookings()
        .then((processed) => {
          stopTimer('success');
          this.metrics.recordBookingEscalations(processed);
        })
        .catch((error) => {
          stopTimer('failure');
          this.logger.error('Booking reconciliation batch failed.', error as Error);
        })
        .finally(() => {
          this.isRunning = false;
        });
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async reconcileStaleBookings(): Promise<number> {
    const staleMinutes = Number(
      this.configService.get<string>('PAYMENT_PENDING_TIMEOUT_MINUTES') ?? '30',
    );

    if (!Number.isFinite(staleMinutes) || staleMinutes <= 0) {
      this.logger.warn('Invalid PAYMENT_PENDING_TIMEOUT_MINUTES configuration. Skipping run.');
      return 0;
    }

    const cutoff = new Date(Date.now() - staleMinutes * 60 * 1000);

    const staleBookings = await this.prisma.booking.findMany({
      where: {
        status: BookingStatus.PENDING_PAYMENT,
        updatedAt: {
          lt: cutoff,
        },
      },
      select: { id: true },
    });

    if (!staleBookings.length) {
      return 0;
    }

    this.logger.warn(`Escalating ${staleBookings.length} pending bookings for manual review.`);

    const note = `Automatically escalated after ${staleMinutes} minutes without payment confirmation.`;

    let successfulEscalations = 0;

    for (const booking of staleBookings) {
      try {
        await this.bookingsService.escalatePendingBookingToAdminReview(booking.id, note);
        successfulEscalations += 1;
      } catch (error) {
        this.logger.error(
          `Failed to escalate booking ${booking.id} during reconciliation run.`,
          error as Error,
        );
      }
    }

    return successfulEscalations;
  }
}
