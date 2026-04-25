import {
  BookingStatus,
  BookingStatusTrigger,
  PaymentProvider,
  PaymentStatus,
} from '@prisma/client';
import { PaymentsService } from './payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymobService } from './paymob.service';
import { EmailService } from '../notifications/email.service';
import { MetricsService } from '../monitoring/metrics.service';
import { PaymobWebhookDto } from './dto/paymob-webhook.dto';

interface BuildServiceOptions {
  bookingStatusBefore?: BookingStatus;
  travelerEmail?: string | null;
  fallbackEmail?: string | null;
}

describe('PaymentsService.handlePaymobWebhook', () => {
  const buildService = (options: BuildServiceOptions = {}) => {
    const {
      bookingStatusBefore = BookingStatus.PENDING_PAYMENT,
      travelerEmail = 'traveler@example.com',
      fallbackEmail = null,
    } = options;

    const paymentRecord = {
      id: 'payment-id',
      bookingId: 'booking-id',
      provider: PaymentProvider.PAYMOB,
      status: PaymentStatus.PENDING,
      amount: { toString: () => '150.00' },
      currency: 'USD',
      redirectUrl: null,
      providerOrderId: 'provider-order-id',
      providerPaymentId: null,
      paymentKey: null,
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
      updatedAt: new Date('2025-01-01T00:00:00.000Z'),
      booking: {
        id: 'booking-id',
        status: BookingStatus.PENDING_PAYMENT,
        referenceCode: 'BK-123',
        totalAmount: { toString: () => '150.00' },
        currency: 'USD',
        userId: 'user-id',
      },
    } as const;

    const updatedPayment = {
      ...paymentRecord,
      status: PaymentStatus.SUCCESS,
      providerPaymentId: 'provider-payment-id',
    } as const;

    const paymentUpdateMock = jest
      .fn()
      .mockImplementation(
        ({ data }: { data: { status?: PaymentStatus; providerPaymentId?: string | null } }) =>
          Promise.resolve({
            ...updatedPayment,
            status: data.status ?? updatedPayment.status,
            providerPaymentId: data.providerPaymentId ?? updatedPayment.providerPaymentId,
          }),
      );
    const bookingFindUniqueMock = jest.fn().mockResolvedValueOnce({ status: bookingStatusBefore });
    const bookingUpdateMock = jest.fn().mockResolvedValue({
      user: { email: travelerEmail },
      userId: 'user-id',
      referenceCode: 'BK-123',
      totalAmount: { toString: () => '150.00' },
      currency: 'USD',
      seatCount: 2,
      trip: {
        airlineName: 'Sky Air',
        origin: 'Cairo',
        destination: 'Dubai',
        departureTime: new Date('2025-02-01T10:00:00.000Z'),
        arrivalTime: new Date('2025-02-01T14:00:00.000Z'),
        infantPrice: 35.5,
      },
    });
    const historyCreateMock = jest.fn().mockResolvedValue(undefined);
    const userFindUniqueMock = jest
      .fn()
      .mockResolvedValue(fallbackEmail ? { email: fallbackEmail } : null);

    const transactionClient = {
      payment: { update: paymentUpdateMock },
      booking: {
        findUnique: bookingFindUniqueMock,
        update: bookingUpdateMock,
      },
      bookingStatusHistory: {
        create: historyCreateMock,
      },
      user: {
        findUnique: userFindUniqueMock,
      },
    };

    const prismaMock = {
      payment: {
        findFirst: jest.fn().mockResolvedValue(paymentRecord),
      },
      $transaction: jest.fn(async (callback: (client: typeof transactionClient) => unknown) => {
        return callback(transactionClient);
      }),
    } as unknown as PrismaService;

    const paymobMock = {
      verifySignature: jest.fn().mockReturnValue(true),
      createPaymentSession: jest.fn(),
      listTransactions: jest.fn(),
    } as unknown as PaymobService;

    const emailMock = {
      sendBookingPaymentConfirmationEmail: jest.fn().mockResolvedValue(undefined),
    } as unknown as EmailService;

    const metricsMock = {
      recordBookingStatusTransition: jest.fn(),
    } as unknown as MetricsService;

    const service = new PaymentsService(prismaMock, paymobMock, emailMock, metricsMock);

    return {
      service,
      prismaMock,
      paymobMock,
      emailMock,
      metricsMock,
      historyCreateMock,
      bookingUpdateMock,
      bookingFindUniqueMock,
      userFindUniqueMock,
      paymentUpdateMock,
    };
  };

  const buildPayload = (
    overrides: Partial<Omit<PaymobWebhookDto, 'obj'>> & {
      obj?: Partial<PaymobWebhookDto['obj']>;
    } = {},
  ): PaymobWebhookDto => {
    const { obj: objOverrides, ...restOverrides } = overrides;

    const baseOrder = {
      id: 123456,
      merchant_order_id: 'BK-123',
    } as const;

    const baseObj = {
      id: 987654,
      amount_cents: '15000',
      created_at: new Date('2025-01-01T00:00:00.000Z').toISOString(),
      currency: 'USD',
      error_occured: false,
      has_parent_transaction: false,
      integration_id: 987,
      is_3d_secure: false,
      is_auth: false,
      is_capture: false,
      is_refunded: false,
      is_standalone_payment: true,
      is_voided: false,
      pending: false,
      success: true,
      owner: 'paymob',
    } satisfies Omit<PaymobWebhookDto['obj'], 'order'>;

    return {
      type: 'TRANSACTION',
      obj: {
        ...baseObj,
        ...(objOverrides ?? {}),
        order: {
          ...baseOrder,
          ...(objOverrides?.order ?? {}),
        },
      },
      ...restOverrides,
    } satisfies PaymobWebhookDto;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('records metrics and history when payment transitions booking to PAYMENT_SUBMITTED', async () => {
    const { service, emailMock, metricsMock, historyCreateMock, prismaMock } = buildService();

    const result = await service.handlePaymobWebhook('signature', buildPayload());

    expect(result.status).toBe(PaymentStatus.SUCCESS);
    expect(prismaMock.payment.findFirst).toHaveBeenCalled();
    expect(historyCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          newStatus: BookingStatus.PAYMENT_SUBMITTED,
          trigger: BookingStatusTrigger.SYSTEM,
          actorUserId: null,
        }),
      }),
    );
    expect(emailMock.sendBookingPaymentConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'traveler@example.com', referenceCode: 'BK-123' }),
    );
    expect(metricsMock.recordBookingStatusTransition).toHaveBeenCalledWith({
      from: BookingStatus.PENDING_PAYMENT,
      to: BookingStatus.PAYMENT_SUBMITTED,
      trigger: BookingStatusTrigger.SYSTEM,
    });
  });

  it('skips metrics and history when booking is no longer pending payment', async () => {
    const { service, metricsMock, historyCreateMock, bookingUpdateMock } = buildService({
      bookingStatusBefore: BookingStatus.ADMIN_REVIEW,
    });

    const result = await service.handlePaymobWebhook('signature', buildPayload());

    expect(result.status).toBe(PaymentStatus.SUCCESS);
    expect(historyCreateMock).not.toHaveBeenCalled();
    expect(bookingUpdateMock).not.toHaveBeenCalled();
    expect(metricsMock.recordBookingStatusTransition).not.toHaveBeenCalled();
  });

  it('throws when signature verification fails', async () => {
    const { service, paymobMock } = buildService();

    (paymobMock.verifySignature as jest.Mock).mockReturnValue(false);

    await expect(service.handlePaymobWebhook('signature', buildPayload())).rejects.toThrow(
      'Invalid Paymob signature.',
    );
  });

  it('keeps payment pending without notifications when Paymob still processing', async () => {
    const {
      service,
      emailMock,
      metricsMock,
      bookingFindUniqueMock,
      bookingUpdateMock,
      historyCreateMock,
      paymentUpdateMock,
    } = buildService();

    const pendingOverrides: Partial<PaymobWebhookDto['obj']> = {
      success: false,
      pending: true,
    };
    const payload = buildPayload({ obj: pendingOverrides });

    expect(payload.obj.pending).toBe(true);
    expect(payload.obj.success).toBe(false);

    const result = await service.handlePaymobWebhook('signature', payload);

    expect(result.status).toBe(PaymentStatus.PENDING);
    expect(paymentUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: PaymentStatus.PENDING }),
      }),
    );
    expect(emailMock.sendBookingPaymentConfirmationEmail).not.toHaveBeenCalled();
    expect(metricsMock.recordBookingStatusTransition).not.toHaveBeenCalled();
    expect(bookingFindUniqueMock).not.toHaveBeenCalled();
    expect(bookingUpdateMock).not.toHaveBeenCalled();
    expect(historyCreateMock).not.toHaveBeenCalled();
  });

  it('marks payment cancelled when Paymob voids the transaction', async () => {
    const {
      service,
      emailMock,
      metricsMock,
      bookingFindUniqueMock,
      bookingUpdateMock,
      historyCreateMock,
      paymentUpdateMock,
    } = buildService();

    const cancelledOverrides: Partial<PaymobWebhookDto['obj']> = {
      success: false,
      pending: false,
      is_voided: true,
    };
    const payload = buildPayload({ obj: cancelledOverrides });

    expect(payload.obj.is_voided).toBe(true);
    expect(payload.obj.success).toBe(false);

    const result = await service.handlePaymobWebhook('signature', payload);

    expect(result.status).toBe(PaymentStatus.CANCELLED);
    expect(paymentUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: PaymentStatus.CANCELLED }),
      }),
    );
    expect(emailMock.sendBookingPaymentConfirmationEmail).not.toHaveBeenCalled();
    expect(metricsMock.recordBookingStatusTransition).not.toHaveBeenCalled();
    expect(bookingFindUniqueMock).not.toHaveBeenCalled();
    expect(bookingUpdateMock).not.toHaveBeenCalled();
    expect(historyCreateMock).not.toHaveBeenCalled();
  });

  it('uses fallback user email when traveler email is missing', async () => {
    const fallbackEmail = 'owner@example.com';
    const { service, emailMock, userFindUniqueMock } = buildService({
      travelerEmail: null,
      fallbackEmail,
    });

    await service.handlePaymobWebhook('signature', buildPayload());

    expect(userFindUniqueMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-id' } }),
    );
    expect(emailMock.sendBookingPaymentConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: fallbackEmail }),
    );
  });

  it('still records metrics when no email is available', async () => {
    const { service, emailMock, metricsMock, bookingFindUniqueMock, userFindUniqueMock } =
      buildService({ travelerEmail: null, fallbackEmail: null });

    await service.handlePaymobWebhook('signature', buildPayload());

    expect(bookingFindUniqueMock).toHaveBeenCalled();
    expect(userFindUniqueMock).toHaveBeenCalled();
    expect(emailMock.sendBookingPaymentConfirmationEmail).not.toHaveBeenCalled();
    expect(metricsMock.recordBookingStatusTransition).toHaveBeenCalledWith({
      from: BookingStatus.PENDING_PAYMENT,
      to: BookingStatus.PAYMENT_SUBMITTED,
      trigger: BookingStatusTrigger.SYSTEM,
    });
  });
});
