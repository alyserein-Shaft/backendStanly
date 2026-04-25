import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PaymentsService } from './payments.service';
import { PaymentsController, PaymobWebhookController } from './payments.controller';
import { AccountingPaymentsController } from './accounting-payments.controller';
import { PaymobService } from './paymob.service';
import { PaymentsReconciliationService } from './payments-reconciliation.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { MonitoringModule } from '../monitoring/monitoring.module';

@Module({
  imports: [PrismaModule, NotificationsModule, MonitoringModule],
  controllers: [PaymentsController, PaymobWebhookController, AccountingPaymentsController],
  providers: [PaymentsService, PaymobService, PaymentsReconciliationService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
