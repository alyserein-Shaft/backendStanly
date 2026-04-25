import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { BookingsService } from './bookings.service';
import { BookingsController } from './bookings.controller';
import { BookingDocumentsController } from './booking-documents.controller';
import { BookingDocumentsService } from './booking-documents.service';
import { BookingReconciliationService } from './booking-reconciliation.service';
import { BookingMaintenanceService } from './booking-maintenance.service';

@Module({
  imports: [PrismaModule, StorageModule, NotificationsModule, MonitoringModule],
  controllers: [BookingsController, BookingDocumentsController],
  providers: [
    BookingsService,
    BookingDocumentsService,
    BookingReconciliationService,
    BookingMaintenanceService,
  ],
  exports: [BookingsService, BookingDocumentsService],
})
export class BookingsModule {}
