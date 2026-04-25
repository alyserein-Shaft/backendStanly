import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PaymentProvider, PaymentStatus } from '@prisma/client';
import { MetricsService } from '../monitoring/metrics.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymobService } from './paymob.service';
import { PaymentsService } from './payments.service';
import { PaymobTransactionDto } from './dto/paymob-transactions.dto';

interface ReconciliationPayment {
  id: string;
  providerOrderId: string | null;
  booking: {
    referenceCode: string;
  };
}

@Injectable()
export class PaymentsReconciliationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsReconciliationService.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly paymobService: PaymobService,
    private readonly paymentsService: PaymentsService,
    private readonly metrics: MetricsService,
  ) {}

  onModuleInit(): void {
    if (!this.isEnabled()) {
      this.logger.log('Payments reconciliation is disabled.');
      return;
    }

    const intervalMs = this.getIntervalMs();
    this.logger.log(`Starting payments reconciliation every ${intervalMs}ms.`);

    this.timer = setInterval(() => {
      if (this.isRunning) {
        this.metrics.recordJobSkipped('payments_reconciliation');
        this.logger.warn(
          'Skipping payments reconciliation run because a previous run is still in progress.',
        );
        return;
      }

      this.isRunning = true;
      const stopTimer = this.metrics.startJobTimer('payments_reconciliation');

      void this.processPendingPayments()
        .then((reconciled) => {
          stopTimer('success');
          if (reconciled > 0) {
            this.logger.log(`Reconciled ${reconciled} stale Paymob payments.`);
          }
        })
        .catch((error) => {
          stopTimer('failure');
          this.logger.error('Payments reconciliation batch failed.', error as Error);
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

  async processPendingPayments(referenceDate: Date = new Date()): Promise<number> {
    const lookbackMinutes = this.getLookbackMinutes();
    if (lookbackMinutes <= 0) {
      return 0;
    }

    const cutoff = new Date(referenceDate.getTime() - lookbackMinutes * 60 * 1000);

    const payments = await this.prisma.payment.findMany({
      where: {
        provider: PaymentProvider.PAYMOB,
        status: PaymentStatus.PENDING,
        updatedAt: { lt: cutoff },
      },
      select: {
        id: true,
        providerOrderId: true,
        booking: {
          select: {
            referenceCode: true,
          },
        },
      },
    });

    if (!payments.length) {
      return 0;
    }

    let reconciledCount = 0;

    for (const payment of payments as ReconciliationPayment[]) {
      try {
        const merchantOrderId = payment.booking.referenceCode;
        if (!merchantOrderId) {
          this.logger.warn(`Skipping payment ${payment.id} because booking reference is missing.`);
          continue;
        }

        const transactionsPage = await this.paymobService.listTransactions({
          merchantOrderId,
          page: 1,
          pageSize: 5,
        });

        const transaction = this.selectMatchingTransaction(
          transactionsPage.data,
          payment.providerOrderId,
        );

        if (!transaction) {
          this.logger.warn(
            `No Paymob transaction found for payment ${payment.id} (order ${merchantOrderId}).`,
          );
          continue;
        }

        const status = this.paymentsService.resolvePaymobStatus({
          success: transaction.success,
          pending: transaction.pending,
          isVoided: transaction.isVoided,
          isRefunded: transaction.isRefunded,
        });

        if (status === PaymentStatus.PENDING) {
          continue;
        }

        await this.paymentsService.applyProviderStatusUpdate(payment.id, {
          status,
          providerPaymentId: transaction.id,
          rawResponse: transaction as unknown as Prisma.InputJsonValue,
          note: 'Payment reconciled via Paymob polling.',
        });

        reconciledCount += 1;
      } catch (error) {
        this.logger.error(`Failed to reconcile payment ${payment.id}.`, error as Error);
      }
    }

    return reconciledCount;
  }

  private isEnabled(): boolean {
    const enabled = this.configService.get<string>('PAYMENTS_RECONCILIATION_ENABLED', 'true');
    return enabled?.toLowerCase() === 'true';
  }

  private getIntervalMs(): number {
    const fallback = 5 * 60 * 1000;
    const configured = Number(
      this.configService.get<string>('PAYMENTS_RECONCILIATION_INTERVAL_MS') ?? fallback,
    );

    if (!Number.isFinite(configured) || configured <= 0) {
      return fallback;
    }

    return configured;
  }

  private getLookbackMinutes(): number {
    const fallback = 30;
    const configured = Number(
      this.configService.get<string>('PAYMENTS_RECONCILIATION_LOOKBACK_MINUTES') ?? fallback,
    );

    if (!Number.isFinite(configured)) {
      return fallback;
    }

    if (configured <= 0) {
      return 0;
    }

    return configured;
  }

  private selectMatchingTransaction(
    transactions: PaymobTransactionDto[],
    providerOrderId: string | null,
  ): PaymobTransactionDto | null {
    if (!transactions.length) {
      return null;
    }

    const normalizedProviderId = providerOrderId?.toString() ?? null;

    if (normalizedProviderId) {
      const directMatch = transactions.find(
        (transaction) =>
          transaction.orderId === normalizedProviderId ||
          transaction.merchantOrderId === normalizedProviderId,
      );

      if (directMatch) {
        return directMatch;
      }
    }

    return transactions[0] ?? null;
  }
}
