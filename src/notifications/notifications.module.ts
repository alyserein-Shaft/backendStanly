import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { EmailService } from './email.service';

@Module({
  imports: [ConfigModule, MonitoringModule],
  providers: [EmailService],
  exports: [EmailService],
})
export class NotificationsModule {}
