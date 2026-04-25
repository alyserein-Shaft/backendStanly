import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  BookingStatus,
  BookingStatusTrigger,
  PaymentProvider,
  PaymentStatus,
  Role,
  Payment,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaymobService } from './paymob.service';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';
import { PaymentResponseDto } from './dto/payment-response.dto';
import { PaymobWebhookDto } from './dto/paymob-webhook.dto';
import {
  AccountingPaymentDetailDto,
  AccountingPaymentDto,
  AccountingPaymentsPageDto,
  AccountingPaymentsQueryDto,
} from './dto/accounting-payments.dto';
import {
  PaymobTransactionsPageDto,
  PaymobTransactionsQueryDto,
} from './dto/paymob-transactions.dto';
import { SanitizedUser } from '../users/users.service';
import { EmailService } from '../notifications/email.service';
import { MetricsService } from '../monitoring/metrics.service';

type PaymentWithBooking = Payment & {
  booking: {
    id: string;
    status: BookingStatus;
    referenceCode: string;
    totalAmount: Prisma.Decimal;
    currency: string;
    userId: string;
  };
};

interface ProviderStatusUpdate {
  status: PaymentStatus;
  providerPaymentId?: string | null;
  rawResponse?: Prisma.InputJsonValue | null;
  note?: string;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paymob: PaymobService,
    private readonly emailService: EmailService,
    private readonly metrics: MetricsService,
  ) {}

  async createPaymentIntent(
    user: SanitizedUser,
    bookingId: string,
    dto: CreatePaymentIntentDto,
  ): Promise<PaymentResponseDto> {
    const booking = await this.getBookingOrThrow(user, bookingId);

    if (booking.status !== BookingStatus.PENDING_PAYMENT) {
      throw new BadRequestException('Payments can only be initiated for pending bookings.');
    }

    const activePayment = await this.prisma.payment.findFirst({
      where: {
        bookingId: booking.id,
        status: { in: [PaymentStatus.PENDING, PaymentStatus.SUCCESS] },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (activePayment) {
      if (activePayment.status === PaymentStatus.SUCCESS) {
        throw new BadRequestException('Booking has already been paid.');
      }

      return this.toResponseDto(activePayment);
    }

    const amount = new Prisma.Decimal(booking.totalAmount);
    const amountCents = Number(amount.mul(100).toDecimalPlaces(0).toString());

    const userName = booking.user?.name?.trim() ?? '';
    const [derivedFirstName, ...remainingNameParts] = userName ? userName.split(/\s+/) : ['Guest'];
    const defaultFirstName = derivedFirstName || 'Guest';
    const defaultLastName = remainingNameParts.length ? remainingNameParts.join(' ') : 'Customer';
    const defaultEmail = booking.user?.email ?? 'guest@example.com';

    const session = await this.paymob.createPaymentSession({
      amountCents,
      currency: booking.currency,
      merchantOrderId: booking.referenceCode,
      billing: {
        firstName: dto.firstName ?? defaultFirstName,
        lastName: dto.lastName ?? defaultLastName,
        email: dto.email ?? defaultEmail,
        phone: dto.phone,
        city: dto.city,
        country: dto.country,
      },
    });

    const payment = await this.prisma.payment.create({
      data: {
        bookingId: booking.id,
        provider: PaymentProvider.PAYMOB,
        status: PaymentStatus.PENDING,
        amount,
        currency: booking.currency,
        providerOrderId: session.orderId,
        paymentKey: session.paymentKey,
        redirectUrl: session.iframeUrl,
        rawResponse: session.raw as Prisma.InputJsonValue,
      },
    });

    return this.toResponseDto(payment);
  }

  async listPayments(user: SanitizedUser, bookingId: string): Promise<PaymentResponseDto[]> {
    await this.getBookingOrThrow(user, bookingId);

    const payments = await this.prisma.payment.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'desc' },
    });

    return payments.map((payment) => this.toResponseDto(payment));
  }

  async handlePaymobWebhook(
    signature: string,
    payload: PaymobWebhookDto,
  ): Promise<PaymentResponseDto> {
    if (!this.paymob.verifySignature(payload, signature)) {
      throw new ForbiddenException('Invalid Paymob signature.');
    }

    const orderId = payload.obj.order?.id ? payload.obj.order.id.toString() : undefined;
    const merchantOrderId = payload.obj.order?.merchant_order_id ?? undefined;
    if (!orderId && !merchantOrderId) {
      throw new BadRequestException('Webhook payload missing order identifier.');
    }

    const searchClauses: Prisma.PaymentWhereInput[] = [];
    if (orderId) {
      searchClauses.push({ providerOrderId: orderId });
    }
    if (merchantOrderId) {
      searchClauses.push({ providerOrderId: merchantOrderId });
      searchClauses.push({ booking: { referenceCode: merchantOrderId } });
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        provider: PaymentProvider.PAYMOB,
        ...(searchClauses.length ? { OR: searchClauses } : {}),
      },
      include: {
        booking: {
          select: {
            id: true,
            status: true,
            referenceCode: true,
            totalAmount: true,
            currency: true,
            userId: true,
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException('Payment related to webhook was not found.');
    }

    const status = this.resolvePaymobStatus({
      success: payload.obj.success,
      pending: payload.obj.pending,
      isVoided: payload.obj.is_voided,
      isRefunded: payload.obj.is_refunded,
    });

    return this.applyProviderStatusUpdate(payment, {
      status,
      providerPaymentId: payload.obj.id.toString(),
      rawResponse: payload as unknown as Prisma.InputJsonValue,
      note: 'Payment confirmed via Paymob webhook.',
    });
  }

  async listPaymentsForAccountant(
    query: AccountingPaymentsQueryDto,
  ): Promise<AccountingPaymentsPageDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const skip = (page - 1) * pageSize;

    if (
      query.minAmount !== undefined &&
      query.maxAmount !== undefined &&
      query.minAmount > query.maxAmount
    ) {
      throw new BadRequestException('minAmount cannot be greater than maxAmount.');
    }

    const where: Prisma.PaymentWhereInput = {};
    const bookingWhere: Prisma.BookingWhereInput = {};

    if (query.provider) {
      where.provider = query.provider;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.bookingReference) {
      bookingWhere.referenceCode = {
        contains: query.bookingReference,
        mode: 'insensitive',
      };
    }

    if (query.travelerEmail) {
      bookingWhere.travelerEmail = {
        contains: query.travelerEmail,
        mode: 'insensitive',
      };
    }

    if (query.agencyId) {
      bookingWhere.userId = query.agencyId;
    }

    if (query.fromCreatedAt || query.toCreatedAt) {
      where.createdAt = {};
      if (query.fromCreatedAt) {
        where.createdAt.gte = new Date(query.fromCreatedAt);
      }
      if (query.toCreatedAt) {
        where.createdAt.lte = new Date(query.toCreatedAt);
      }
    }

    if (query.minAmount !== undefined || query.maxAmount !== undefined) {
      where.amount = {};
      if (query.minAmount !== undefined) {
        where.amount.gte = new Prisma.Decimal(query.minAmount);
      }
      if (query.maxAmount !== undefined) {
        where.amount.lte = new Prisma.Decimal(query.maxAmount);
      }
    }

    if (Object.keys(bookingWhere).length) {
      where.booking = {
        is: bookingWhere,
      };
    }

    const [total, payments] = await this.prisma.$transaction([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        include: {
          booking: {
            select: {
              id: true,
              referenceCode: true,
              status: true,
              user: {
                select: {
                  name: true,
                  email: true,
                },
              },
              trip: {
                select: {
                  airlineName: true,
                  origin: true,
                  destination: true,
                  departureTime: true,
                  arrivalTime: true,
                  infantPrice: true,
                },
              },
            },
          },
        },
      }),
    ]);

    const data = payments.map((payment) => this.toAccountingDto(payment));
    const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;

    return {
      data,
      meta: {
        total,
        page,
        pageSize,
        totalPages,
      },
    };
  }

  async getPaymentDetailForAccountant(paymentId: string): Promise<AccountingPaymentDetailDto> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        booking: {
          select: {
            id: true,
            referenceCode: true,
            status: true,
            user: {
              select: {
                name: true,
                email: true,
              },
            },
            trip: {
              select: {
                airlineName: true,
                origin: true,
                destination: true,
                departureTime: true,
                arrivalTime: true,
                infantPrice: true,
              },
            },
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found.');
    }

    const base = this.toAccountingDto(payment);
    return {
      ...base,
      rawResponse: (payment.rawResponse as Record<string, unknown>) ?? null,
    };
  }

  async fetchPaymobTransactions(
    query: PaymobTransactionsQueryDto,
  ): Promise<PaymobTransactionsPageDto> {
    return this.paymob.listTransactions(query);
  }

  resolvePaymobStatus(flags: {
    success?: boolean;
    pending?: boolean;
    isVoided?: boolean;
    isRefunded?: boolean;
  }): PaymentStatus {
    const success = Boolean(flags.success);
    const pending = Boolean(flags.pending);
    const isVoided = Boolean(flags.isVoided);
    const isRefunded = Boolean(flags.isRefunded);

    if (success && !pending) {
      return PaymentStatus.SUCCESS;
    }

    if (pending) {
      return PaymentStatus.PENDING;
    }

    if (isVoided || isRefunded) {
      return PaymentStatus.CANCELLED;
    }

    return PaymentStatus.FAILED;
  }

  async applyProviderStatusUpdate(
    paymentOrId: PaymentWithBooking | string,
    update: ProviderStatusUpdate,
  ): Promise<PaymentResponseDto> {
    let paymentRecord: PaymentWithBooking | null;

    if (typeof paymentOrId === 'string') {
      const fetched = await this.prisma.payment.findFirst({
        where: { id: paymentOrId },
        include: {
          booking: {
            select: {
              id: true,
              status: true,
              referenceCode: true,
              totalAmount: true,
              currency: true,
              userId: true,
            },
          },
        },
      });

      paymentRecord = fetched as unknown as PaymentWithBooking | null;
    } else {
      paymentRecord = paymentOrId;
    }

    if (!paymentRecord) {
      throw new NotFoundException('Payment related to provider update was not found.');
    }

    return this.processStatusUpdate(paymentRecord, update);
  }

  private async processStatusUpdate(
    payment: PaymentWithBooking,
    update: ProviderStatusUpdate,
  ): Promise<PaymentResponseDto> {
    const note = update.note ?? 'Payment status updated via provider.';

    let notificationPayload: {
      to: string;
      referenceCode: string;
      totalAmount: number;
      currency: string;
      seatCount: number;
      airlineName: string;
      origin: string;
      destination: string;
      departureTime: Date;
      arrivalTime: Date;
    } | null = null;

    let statusTransition: {
      from: BookingStatus;
      to: BookingStatus;
      trigger: BookingStatusTrigger;
    } | null = null;

    const data: Prisma.PaymentUpdateInput = {
      status: update.status,
    };

    if (update.providerPaymentId !== undefined) {
      data.providerPaymentId = update.providerPaymentId;
    }

    if (update.rawResponse !== undefined) {
      data.rawResponse = update.rawResponse;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data,
      });

      if (update.status === PaymentStatus.SUCCESS) {
        const bookingBeforeUpdate = await tx.booking.findUnique({
          where: { id: payment.bookingId },
          select: { status: true },
        });

        if (bookingBeforeUpdate && bookingBeforeUpdate.status === BookingStatus.PENDING_PAYMENT) {
          const bookingAfterUpdate = await tx.booking.update({
            where: { id: payment.bookingId },
            data: { status: BookingStatus.PAYMENT_SUBMITTED },
            include: {
              user: {
                select: {
                  email: true,
                },
              },
              trip: {
                select: {
                  airlineName: true,
                  origin: true,
                  destination: true,
                  departureTime: true,
                  arrivalTime: true,
                  infantPrice: true,
                },
              },
            },
          });

          await tx.bookingStatusHistory.create({
            data: {
              bookingId: payment.bookingId,
              previousStatus: bookingBeforeUpdate.status,
              newStatus: BookingStatus.PAYMENT_SUBMITTED,
              trigger: BookingStatusTrigger.SYSTEM,
              actorUserId: null,
              note,
            },
          });

          statusTransition = {
            from: bookingBeforeUpdate.status,
            to: BookingStatus.PAYMENT_SUBMITTED,
            trigger: BookingStatusTrigger.SYSTEM,
          };

          let travelerEmail = bookingAfterUpdate.user?.email ?? null;
          if (!travelerEmail) {
            const fallbackUser = await tx.user.findUnique({
              where: { id: bookingAfterUpdate.userId },
              select: { email: true },
            });
            travelerEmail = fallbackUser?.email ?? null;
          }

          if (travelerEmail) {
            notificationPayload = {
              to: travelerEmail,
              referenceCode: bookingAfterUpdate.referenceCode,
              totalAmount: Number(bookingAfterUpdate.totalAmount),
              currency: bookingAfterUpdate.currency,
              seatCount: bookingAfterUpdate.seatCount,
              airlineName: bookingAfterUpdate.trip.airlineName,
              origin: bookingAfterUpdate.trip.origin,
              destination: bookingAfterUpdate.trip.destination,
              departureTime: bookingAfterUpdate.trip.departureTime,
              arrivalTime: bookingAfterUpdate.trip.arrivalTime,
            };
          }
        }
      }

      return updatedPayment;
    });

    if (notificationPayload) {
      await this.emailService.sendBookingPaymentConfirmationEmail(notificationPayload);
    }

    if (statusTransition) {
      this.metrics.recordBookingStatusTransition(statusTransition);
    }

    return this.toResponseDto(updated);
  }

  private async getBookingOrThrow(user: SanitizedUser, bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
          },
        },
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

  private toResponseDto(payment: Payment): PaymentResponseDto {
    return {
      id: payment.id,
      bookingId: payment.bookingId,
      provider: payment.provider,
      status: payment.status,
      amount: Number(payment.amount),
      currency: payment.currency,
      redirectUrl: payment.redirectUrl ?? null,
      providerOrderId: payment.providerOrderId ?? null,
      providerPaymentId: payment.providerPaymentId ?? null,
      paymentKey: payment.paymentKey ?? null,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }

  private toAccountingDto(
    payment: Payment & {
      booking: {
        id: string;
        referenceCode: string;
        status: BookingStatus;
        user: { name: string | null; email: string | null } | null;
        trip: {
          airlineName: string;
          origin: string;
          destination: string;
          departureTime: Date;
          arrivalTime: Date;
          infantPrice: Prisma.Decimal;
        } | null;
      } | null;
    },
  ): AccountingPaymentDto {
    return {
      id: payment.id,
      bookingId: payment.bookingId,
      bookingReference: payment.booking?.referenceCode ?? 'N/A',
      provider: payment.provider,
      status: payment.status,
      amount: Number(payment.amount),
      currency: payment.currency,
      travelerName: payment.booking?.user?.name ?? null,
      travelerEmail: payment.booking?.user?.email ?? null,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
      redirectUrl: payment.redirectUrl ?? null,
      providerOrderId: payment.providerOrderId ?? null,
      providerPaymentId: payment.providerPaymentId ?? null,
      tripSummary: payment.booking?.trip
        ? {
            airlineName: payment.booking.trip.airlineName,
            origin: payment.booking.trip.origin,
            destination: payment.booking.trip.destination,
            departureTime: payment.booking.trip.departureTime,
            arrivalTime: payment.booking.trip.arrivalTime,
            infantPrice: Number(payment.booking.trip.infantPrice),
          }
        : null,
    };
  }
}
