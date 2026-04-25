import { Injectable } from '@nestjs/common';
import { BookingStatus, InvoiceStatus, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  AnalyticsOverviewDto,
  BookingChannelBreakdownDto,
  BookingTotalsDto,
  BookingTrendPointDto,
  RevenueTotalDto,
  RevenueTrendPointDto,
} from './dto/overview.dto';
import {
  AnalyticsOperationsSnapshotDto,
  OperationsBookingQueueDto,
  OperationsDocumentsQueueDto,
  OperationsInvoicingQueueDto,
  OperationsPaymentsQueueDto,
} from './dto/operations.dto';
import {
  AnalyticsPerformanceDto,
  BookingPerformanceDto,
  PaymentPerformanceDto,
  TopRouteDto,
} from './dto/performance.dto';
import { AgencyPerformanceDto, AnalyticsAgencyPerformanceDto } from './dto/agency-performance.dto';
import {
  AnalyticsForecastDto,
  ForecastHistoryPointDto,
  ForecastPredictionPointDto,
} from './dto/forecast.dto';

interface BookingTrendRow {
  date: Date;
  total: number;
  confirmed: number;
  cancelled: number;
}

interface RevenueTrendRow {
  date: Date;
  currency: string;
  amount: string;
}

interface TopRouteRow {
  origin: string;
  destination: string;
  bookings: number;
}

interface ConfirmationHoursRow {
  hours: string | null;
}

interface AgencyPerformanceRow {
  agencyId: string;
  agencyName: string | null;
  bookingCount: number;
  confirmedCount: number;
  cancelledCount: number;
  totalRevenue: string | null;
}

interface BookingHistoryRow {
  date: Date;
  bookings: number;
}

interface RevenueHistoryRow {
  date: Date;
  revenue: string;
}

@Injectable()
export class AnalyticsService {
  private static readonly ACTIVE_STATUSES: BookingStatus[] = [
    BookingStatus.PENDING_PAYMENT,
    BookingStatus.PAYMENT_SUBMITTED,
    BookingStatus.ADMIN_REVIEW,
  ];

  constructor(private readonly prisma: PrismaService) {}

  async getOverview(days = 7): Promise<AnalyticsOverviewDto> {
    const windowSize = Math.min(Math.max(days, 1), 90);
    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - (windowSize - 1));
    from.setUTCHours(0, 0, 0, 0);

    const [bookingTotals, channelBreakdown, bookingTrend, revenueTotals, revenueTrend] =
      await Promise.all([
        this.computeBookingTotals(),
        this.computeChannelBreakdown(),
        this.computeBookingTrend(from),
        this.computeRevenueTotals(),
        this.computeRevenueTrend(from),
      ]);

    return {
      range: {
        from: from.toISOString(),
        to: now.toISOString(),
      },
      bookingTotals,
      channelBreakdown,
      bookingTrend,
      revenueTotals,
      revenueTrend,
    };
  }

  async getOperationsSnapshot(): Promise<AnalyticsOperationsSnapshotDto> {
    const now = new Date();

    const [
      pendingPayment,
      paymentSubmitted,
      adminReview,
      offlineFollowup,
      missingDocuments,
      awaitingReviewDocuments,
      draftInvoices,
      awaitingPaymentInvoices,
      pendingPayments,
      failedPayments,
    ] = await Promise.all([
      this.prisma.booking.count({
        where: { status: BookingStatus.PENDING_PAYMENT },
      }),
      this.prisma.booking.count({
        where: { status: BookingStatus.PAYMENT_SUBMITTED },
      }),
      this.prisma.booking.count({
        where: { status: BookingStatus.ADMIN_REVIEW },
      }),
      this.prisma.booking.count({
        where: {
          offlineReference: { not: null },
          status: { in: [BookingStatus.PAYMENT_SUBMITTED, BookingStatus.ADMIN_REVIEW] },
        },
      }),
      this.prisma.booking.count({
        where: {
          status: { in: [BookingStatus.PAYMENT_SUBMITTED, BookingStatus.ADMIN_REVIEW] },
          documents: { none: {} },
        },
      }),
      this.prisma.booking.count({
        where: {
          status: BookingStatus.ADMIN_REVIEW,
          documents: { some: {} },
        },
      }),
      this.prisma.invoice.count({
        where: { status: InvoiceStatus.DRAFT },
      }),
      this.prisma.invoice.count({
        where: { status: InvoiceStatus.ISSUED },
      }),
      this.prisma.payment.count({
        where: { status: PaymentStatus.PENDING },
      }),
      this.prisma.payment.count({
        where: { status: PaymentStatus.FAILED },
      }),
    ]);

    const bookingQueue: OperationsBookingQueueDto = {
      pendingPayment,
      paymentSubmitted,
      adminReview,
      offlineFollowup,
    };

    const documentsQueue: OperationsDocumentsQueueDto = {
      missing: missingDocuments,
      awaitingReview: awaitingReviewDocuments,
    };

    const invoicingQueue: OperationsInvoicingQueueDto = {
      draft: draftInvoices,
      awaitingPayment: awaitingPaymentInvoices,
    };

    const paymentsQueue: OperationsPaymentsQueueDto = {
      pending: pendingPayments,
      failed: failedPayments,
    };

    return {
      bookingQueue,
      documentsQueue,
      invoicingQueue,
      paymentsQueue,
      generatedAt: now.toISOString(),
    };
  }

  private async computeBookingTotals(): Promise<BookingTotalsDto> {
    const [total, active, confirmed, cancelled] = await Promise.all([
      this.prisma.booking.count(),
      this.prisma.booking.count({
        where: { status: { in: AnalyticsService.ACTIVE_STATUSES } },
      }),
      this.prisma.booking.count({
        where: { status: BookingStatus.CONFIRMED },
      }),
      this.prisma.booking.count({
        where: { status: { in: [BookingStatus.CANCELLED, BookingStatus.REJECTED] } },
      }),
    ]);

    return {
      total,
      active,
      confirmed,
      cancelled,
    };
  }

  private async computeChannelBreakdown(): Promise<BookingChannelBreakdownDto[]> {
    const grouped = await this.prisma.booking.groupBy({
      by: ['channel'],
      _count: true,
      orderBy: { channel: 'asc' },
    });

    return grouped.map((entry) => ({
      channel: entry.channel,
      count: entry._count,
    }));
  }

  private async computeBookingTrend(from: Date): Promise<BookingTrendPointDto[]> {
    const rows = await this.prisma.$queryRaw<BookingTrendRow[]>`
      SELECT
        date_trunc('day', "createdAt") AS date,
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE "status" = 'CONFIRMED')::int AS confirmed,
        COUNT(*) FILTER (WHERE "status" IN ('CANCELLED', 'REJECTED'))::int AS cancelled
      FROM "Booking"
      WHERE "createdAt" >= ${from}
      GROUP BY date
      ORDER BY date ASC
    `;

    return rows.map((row) => ({
      date: this.toDateBucket(row.date),
      total: Number(row.total) || 0,
      confirmed: Number(row.confirmed) || 0,
      cancelled: Number(row.cancelled) || 0,
    }));
  }

  private async computeRevenueTotals(): Promise<RevenueTotalDto[]> {
    const grouped = await this.prisma.payment.groupBy({
      by: ['currency'],
      where: { status: PaymentStatus.SUCCESS },
      _sum: { amount: true },
      orderBy: { currency: 'asc' },
    });

    return grouped
      .filter((entry) => entry._sum.amount)
      .map((entry) => ({
        currency: entry.currency,
        amount: Number(entry._sum.amount ?? 0),
      }));
  }

  private async computeRevenueTrend(from: Date): Promise<RevenueTrendPointDto[]> {
    const rows = await this.prisma.$queryRaw<RevenueTrendRow[]>`
      SELECT
        date_trunc('day', "createdAt") AS date,
        "currency",
        COALESCE(SUM("amount"), 0)::text AS amount
      FROM "Payment"
      WHERE "status" = 'SUCCESS' AND "createdAt" >= ${from}
      GROUP BY date, "currency"
      ORDER BY date ASC, "currency" ASC
    `;

    return rows.map((row) => ({
      date: this.toDateBucket(row.date),
      currency: row.currency,
      amount: parseFloat(row.amount) || 0,
    }));
  }

  private toDateBucket(input: Date): string {
    const bucket = new Date(input);
    bucket.setUTCHours(0, 0, 0, 0);
    return bucket.toISOString().split('T')[0];
  }

  async getPerformance(days = 30): Promise<AnalyticsPerformanceDto> {
    const windowSize = Math.min(Math.max(days, 7), 180);
    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - (windowSize - 1));
    from.setUTCHours(0, 0, 0, 0);

    const [
      totalBookings,
      confirmedBookings,
      cancelledBookings,
      successPayments,
      failedPayments,
      pendingPayments,
      topRouteRows,
      confirmationHoursRows,
    ] = await Promise.all([
      this.prisma.booking.count({
        where: { createdAt: { gte: from } },
      }),
      this.prisma.booking.count({
        where: { createdAt: { gte: from }, status: BookingStatus.CONFIRMED },
      }),
      this.prisma.booking.count({
        where: {
          createdAt: { gte: from },
          status: { in: [BookingStatus.CANCELLED, BookingStatus.REJECTED] },
        },
      }),
      this.prisma.payment.count({
        where: { createdAt: { gte: from }, status: PaymentStatus.SUCCESS },
      }),
      this.prisma.payment.count({
        where: { createdAt: { gte: from }, status: PaymentStatus.FAILED },
      }),
      this.prisma.payment.count({
        where: { createdAt: { gte: from }, status: PaymentStatus.PENDING },
      }),
      this.prisma.$queryRaw<TopRouteRow[]>`
        SELECT
          t."origin" AS origin,
          t."destination" AS destination,
          COUNT(*)::int AS bookings
        FROM "Booking" b
        JOIN "Trip" t ON t."id" = b."tripId"
        WHERE b."createdAt" >= ${from}
        GROUP BY t."origin", t."destination"
        ORDER BY bookings DESC
        LIMIT 5
      `,
      this.prisma.$queryRaw<ConfirmationHoursRow[]>`
        WITH booking_window AS (
          SELECT "id" FROM "Booking" WHERE "createdAt" >= ${from}
        ),
        pending AS (
          SELECT bsh."bookingId", MIN(bsh."createdAt") AS pending_at
          FROM "BookingStatusHistory" bsh
          JOIN booking_window bw ON bw."id" = bsh."bookingId"
          WHERE bsh."newStatus" = 'PENDING_PAYMENT'
          GROUP BY bsh."bookingId"
        ),
        confirmed AS (
          SELECT bsh."bookingId", MIN(bsh."createdAt") AS confirmed_at
          FROM "BookingStatusHistory" bsh
          JOIN booking_window bw ON bw."id" = bsh."bookingId"
          WHERE bsh."newStatus" = 'CONFIRMED'
          GROUP BY bsh."bookingId"
        )
        SELECT AVG(EXTRACT(EPOCH FROM (c.confirmed_at - p.pending_at)) / 3600.0) AS hours
        FROM pending p
        JOIN confirmed c ON c."bookingId" = p."bookingId"
        WHERE c.confirmed_at > p.pending_at
      `,
    ]);

    const bookings: BookingPerformanceDto = {
      total: totalBookings,
      confirmed: confirmedBookings,
      cancelled: cancelledBookings,
      confirmedRate:
        totalBookings > 0 ? Number(((confirmedBookings / totalBookings) * 100).toFixed(2)) : 0,
    };

    const successDenominator = successPayments + failedPayments;
    const payments: PaymentPerformanceDto = {
      success: successPayments,
      failed: failedPayments,
      pending: pendingPayments,
      successRate:
        successDenominator > 0
          ? Number(((successPayments / successDenominator) * 100).toFixed(2))
          : 0,
    };

    const topRoutes: TopRouteDto[] = topRouteRows.map((row) => ({
      origin: row.origin,
      destination: row.destination,
      bookings: Number(row.bookings) || 0,
    }));

    const averageConfirmationHours = (() => {
      if (!confirmationHoursRows.length) {
        return 0;
      }
      const value = confirmationHoursRows[0]?.hours;
      return value ? Number(parseFloat(value).toFixed(2)) : 0;
    })();

    return {
      from: from.toISOString(),
      to: now.toISOString(),
      bookings,
      payments,
      topRoutes,
      averageConfirmationHours,
    };
  }

  async getAgencyPerformance(days = 30): Promise<AnalyticsAgencyPerformanceDto> {
    const windowSize = Math.min(Math.max(days, 7), 180);
    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - (windowSize - 1));
    from.setUTCHours(0, 0, 0, 0);

    const rows = await this.prisma.$queryRaw<AgencyPerformanceRow[]>`
      SELECT
        u."id" AS "agencyId",
        u."name" AS "agencyName",
        COUNT(*)::int AS "bookingCount",
        COUNT(*) FILTER (WHERE b."status" = 'CONFIRMED')::int AS "confirmedCount",
        COUNT(*) FILTER (WHERE b."status" IN ('CANCELLED', 'REJECTED'))::int AS "cancelledCount",
        COALESCE(SUM(b."totalAmount"), 0)::text AS "totalRevenue"
      FROM "Booking" b
      JOIN "User" u ON u."id" = b."userId"
      WHERE b."createdAt" >= ${from}
        AND b."channel" = 'AGENCY_PORTAL'
        AND u."role" = 'AGENCY'
      GROUP BY u."id", u."name"
      ORDER BY "bookingCount" DESC
      LIMIT 10
    `;

    const agencies: AgencyPerformanceDto[] = rows.map((row) => {
      const bookingCount = Number(row.bookingCount) || 0;
      const confirmedCount = Number(row.confirmedCount) || 0;
      const totalRevenue = row.totalRevenue ? Number(parseFloat(row.totalRevenue).toFixed(2)) : 0;
      const confirmationRate =
        bookingCount > 0 ? Number(((confirmedCount / bookingCount) * 100).toFixed(2)) : 0;

      return {
        agencyId: row.agencyId,
        agencyName: row.agencyName ?? 'Unnamed Agency',
        bookingCount,
        confirmedCount,
        cancelledCount: Number(row.cancelledCount) || 0,
        confirmationRate,
        totalRevenue,
      };
    });

    return {
      from: from.toISOString(),
      to: now.toISOString(),
      agencies,
    };
  }

  async getForecast(windowDays = 30, forecastDays = 14): Promise<AnalyticsForecastDto> {
    const historyWindow = Math.min(Math.max(windowDays, 7), 90);
    const futureWindow = Math.min(Math.max(forecastDays, 1), 30);

    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - (historyWindow - 1));
    from.setUTCHours(0, 0, 0, 0);

    const [bookingRows, revenueRows] = await Promise.all([
      this.prisma.$queryRaw<BookingHistoryRow[]>`
        SELECT date_trunc('day', "createdAt") AS date, COUNT(*)::int AS bookings
        FROM "Booking"
        WHERE "createdAt" >= ${from}
        GROUP BY date
        ORDER BY date ASC
      `,
      this.prisma.$queryRaw<RevenueHistoryRow[]>`
        SELECT date_trunc('day', "createdAt") AS date, COALESCE(SUM("amount"), 0)::text AS revenue
        FROM "Payment"
        WHERE "status" = 'SUCCESS' AND "createdAt" >= ${from}
        GROUP BY date
        ORDER BY date ASC
      `,
    ]);

    const bookingsMap = new Map<string, number>();
    for (const row of bookingRows) {
      bookingsMap.set(this.toDateBucket(row.date), Number(row.bookings) || 0);
    }

    const revenueMap = new Map<string, number>();
    for (const row of revenueRows) {
      revenueMap.set(this.toDateBucket(row.date), parseFloat(row.revenue) || 0);
    }

    const history: ForecastHistoryPointDto[] = [];
    const cursor = new Date(from);
    const historyTotals = {
      bookings: 0,
      revenue: 0,
    };

    while (cursor <= now) {
      const bucket = this.toDateBucket(cursor);
      const bookings = bookingsMap.get(bucket) ?? 0;
      const revenue = revenueMap.get(bucket) ?? 0;

      history.push({
        date: bucket,
        bookings,
        revenue: Number(revenue.toFixed(2)),
      });

      historyTotals.bookings += bookings;
      historyTotals.revenue += revenue;

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const historyLength = history.length || 1;
    const averageBookings = historyTotals.bookings / historyLength;
    const averageRevenue = historyTotals.revenue / historyLength;

    const forecast: ForecastPredictionPointDto[] = [];
    const futureCursor = new Date(now);
    futureCursor.setUTCHours(0, 0, 0, 0);

    for (let i = 1; i <= futureWindow; i += 1) {
      futureCursor.setUTCDate(futureCursor.getUTCDate() + 1);
      const bucket = this.toDateBucket(futureCursor);

      forecast.push({
        date: bucket,
        bookings: Math.max(0, Math.round(averageBookings)),
        revenue: Number(Math.max(0, averageRevenue).toFixed(2)),
      });
    }

    return {
      from: from.toISOString(),
      to: now.toISOString(),
      generatedAt: new Date().toISOString(),
      history,
      forecast,
    };
  }
}
