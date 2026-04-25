import { PaymentStatus } from '@prisma/client';
import { PaymentsReconciliationService } from './payments-reconciliation.service';

const buildConfigMock = (overrides: Record<string, unknown> = {}) => {
  const get = jest.fn((key: string, defaultValue?: unknown) => {
    if (overrides[key] !== undefined) {
      return overrides[key];
    }

    switch (key) {
      case 'PAYMENTS_RECONCILIATION_ENABLED':
        return 'true';
      case 'PAYMENTS_RECONCILIATION_INTERVAL_MS':
        return '300000';
      case 'PAYMENTS_RECONCILIATION_LOOKBACK_MINUTES':
        return '30';
      default:
        return defaultValue;
    }
  });

  return { get } as unknown as Record<string, unknown>;
};

describe('PaymentsReconciliationService', () => {
  const buildService = (configOverrides: Record<string, unknown> = {}) => {
    const configService = buildConfigMock(configOverrides);
    const paymentFindManyMock = jest.fn();
    const prismaMock = {
      payment: {
        findMany: paymentFindManyMock,
      },
    } as unknown as Record<string, unknown>;

    const listTransactionsMock = jest.fn();
    const paymobService = {
      listTransactions: listTransactionsMock,
    } as unknown as Record<string, unknown>;

    const resolvePaymobStatusMock = jest
      .fn()
      .mockImplementation(
        (flags: {
          success?: boolean;
          pending?: boolean;
          isVoided?: boolean;
          isRefunded?: boolean;
        }) => {
          if (flags.isVoided || flags.isRefunded) {
            return PaymentStatus.CANCELLED;
          }

          if (flags.success && !flags.pending) {
            return PaymentStatus.SUCCESS;
          }

          if (flags.pending) {
            return PaymentStatus.PENDING;
          }

          return PaymentStatus.FAILED;
        },
      );

    const applyProviderStatusUpdateMock = jest.fn().mockResolvedValue({ id: 'payment-id' });

    const paymentsService = {
      resolvePaymobStatus: resolvePaymobStatusMock,
      applyProviderStatusUpdate: applyProviderStatusUpdateMock,
    } as unknown as Record<string, unknown>;

    const metricsService = {
      startJobTimer: jest.fn().mockReturnValue(jest.fn()),
      recordJobSkipped: jest.fn(),
    } as unknown as Record<string, unknown>;

    const service = new PaymentsReconciliationService(
      configService as never,
      prismaMock as never,
      paymobService as never,
      paymentsService as never,
      metricsService as never,
    );

    return {
      service,
      paymentFindManyMock,
      listTransactionsMock,
      resolvePaymobStatusMock,
      applyProviderStatusUpdateMock,
    };
  };

  it('reconciles stale pending payments using Paymob status', async () => {
    const {
      service,
      paymentFindManyMock,
      listTransactionsMock,
      resolvePaymobStatusMock,
      applyProviderStatusUpdateMock,
    } = buildService();

    paymentFindManyMock.mockResolvedValue([
      {
        id: 'payment-1',
        providerOrderId: 'order-123',
        booking: { referenceCode: 'BK-123' },
      },
    ]);

    listTransactionsMock.mockResolvedValue({
      data: [
        {
          id: 'txn-1',
          success: true,
          pending: false,
          isVoided: false,
          isRefunded: false,
          orderId: 'order-123',
          merchantOrderId: 'BK-123',
        },
      ],
      meta: {
        total: 1,
        count: 1,
        perPage: 1,
        currentPage: 1,
        totalPages: 1,
      },
    });

    const reconciled = await service.processPendingPayments(new Date('2025-01-01T00:30:00Z'));

    expect(reconciled).toBe(1);
    expect(resolvePaymobStatusMock).toHaveBeenCalledWith({
      success: true,
      pending: false,
      isVoided: false,
      isRefunded: false,
    });
    expect(applyProviderStatusUpdateMock).toHaveBeenCalledWith('payment-1', {
      status: PaymentStatus.SUCCESS,
      providerPaymentId: 'txn-1',
      rawResponse: expect.any(Object),
      note: 'Payment reconciled via Paymob polling.',
    });
  });

  it('skips updates when Paymob status remains pending', async () => {
    const { service, paymentFindManyMock, listTransactionsMock, applyProviderStatusUpdateMock } =
      buildService();

    paymentFindManyMock.mockResolvedValue([
      {
        id: 'payment-1',
        providerOrderId: 'order-123',
        booking: { referenceCode: 'BK-123' },
      },
    ]);

    listTransactionsMock.mockResolvedValue({
      data: [
        {
          id: 'txn-1',
          success: false,
          pending: true,
          isVoided: false,
          isRefunded: false,
          orderId: 'order-123',
          merchantOrderId: 'BK-123',
        },
      ],
      meta: {
        total: 1,
        count: 1,
        perPage: 1,
        currentPage: 1,
        totalPages: 1,
      },
    });

    const reconciled = await service.processPendingPayments(new Date('2025-01-01T00:30:00Z'));

    expect(reconciled).toBe(0);
    expect(applyProviderStatusUpdateMock).not.toHaveBeenCalled();
  });

  it('ignores payments when no matching transactions are returned', async () => {
    const { service, paymentFindManyMock, listTransactionsMock, applyProviderStatusUpdateMock } =
      buildService();

    paymentFindManyMock.mockResolvedValue([
      {
        id: 'payment-1',
        providerOrderId: 'order-123',
        booking: { referenceCode: 'BK-123' },
      },
    ]);

    listTransactionsMock.mockResolvedValue({
      data: [],
      meta: {
        total: 0,
        count: 0,
        perPage: 1,
        currentPage: 1,
        totalPages: 1,
      },
    });

    const reconciled = await service.processPendingPayments(new Date('2025-01-01T00:30:00Z'));

    expect(reconciled).toBe(0);
    expect(applyProviderStatusUpdateMock).not.toHaveBeenCalled();
  });

  it('cancels payments when Paymob reports a voided transaction', async () => {
    const {
      service,
      paymentFindManyMock,
      listTransactionsMock,
      resolvePaymobStatusMock,
      applyProviderStatusUpdateMock,
    } = buildService();

    paymentFindManyMock.mockResolvedValue([
      {
        id: 'payment-1',
        providerOrderId: 'order-123',
        booking: { referenceCode: 'BK-123' },
      },
    ]);

    listTransactionsMock.mockResolvedValue({
      data: [
        {
          id: 'txn-1',
          success: false,
          pending: false,
          isVoided: true,
          isRefunded: false,
          orderId: 'order-123',
          merchantOrderId: 'BK-123',
        },
      ],
      meta: {
        total: 1,
        count: 1,
        perPage: 1,
        currentPage: 1,
        totalPages: 1,
      },
    });

    const reconciled = await service.processPendingPayments(new Date('2025-01-01T00:30:00Z'));

    expect(reconciled).toBe(1);
    expect(resolvePaymobStatusMock).toHaveBeenCalledWith({
      success: false,
      pending: false,
      isVoided: true,
      isRefunded: false,
    });
    expect(applyProviderStatusUpdateMock).toHaveBeenCalledWith('payment-1', {
      status: PaymentStatus.CANCELLED,
      providerPaymentId: 'txn-1',
      rawResponse: expect.any(Object),
      note: 'Payment reconciled via Paymob polling.',
    });
  });

  it('skips processing entirely when lookback window is disabled', async () => {
    const { service, paymentFindManyMock, listTransactionsMock, applyProviderStatusUpdateMock } =
      buildService({ PAYMENTS_RECONCILIATION_LOOKBACK_MINUTES: '0' });

    const reconciled = await service.processPendingPayments(new Date('2025-01-01T00:30:00Z'));

    expect(reconciled).toBe(0);
    expect(paymentFindManyMock).not.toHaveBeenCalled();
    expect(listTransactionsMock).not.toHaveBeenCalled();
    expect(applyProviderStatusUpdateMock).not.toHaveBeenCalled();
  });
});
