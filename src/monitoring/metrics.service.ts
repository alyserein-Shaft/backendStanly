import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { BookingChannel, BookingStatus, BookingStatusTrigger } from '@prisma/client';
import { Registry, collectDefaultMetrics, Counter, Histogram } from 'prom-client';

type EmailDispatchResult = 'sent' | 'failed' | 'fallback';
type JobResult = 'success' | 'failure' | 'skipped';

@Injectable()
export class MetricsService implements OnModuleDestroy {
  private readonly register: Registry;
  private readonly bookingsCreatedCounter: Counter<'channel'>;
  private readonly bookingStatusTransitionCounter: Counter<'from' | 'to' | 'trigger'>;
  private readonly bookingEscalationsCounter: Counter<'cause'>;
  private readonly emailDispatchCounter: Counter<'template' | 'result'>;
  private readonly jobRunsCounter: Counter<'job' | 'result'>;
  private readonly jobDurationHistogram: Histogram<'job' | 'result'>;

  constructor() {
    this.register = new Registry();
    collectDefaultMetrics({ register: this.register });

    this.bookingsCreatedCounter = new Counter({
      name: 'bookings_created_total',
      help: 'Total number of bookings created by acquisition channel.',
      registers: [this.register],
      labelNames: ['channel'],
    });

    this.bookingStatusTransitionCounter = new Counter({
      name: 'booking_status_transitions_total',
      help: 'Total number of booking status transitions.',
      registers: [this.register],
      labelNames: ['from', 'to', 'trigger'],
    });

    this.bookingEscalationsCounter = new Counter({
      name: 'booking_escalations_total',
      help: 'Number of bookings escalated by automated reconciliation jobs.',
      registers: [this.register],
      labelNames: ['cause'],
    });

    this.emailDispatchCounter = new Counter({
      name: 'email_dispatch_total',
      help: 'Total number of transactional email attempts grouped by template and outcome.',
      registers: [this.register],
      labelNames: ['template', 'result'],
    });

    this.jobRunsCounter = new Counter({
      name: 'background_job_runs_total',
      help: 'Number of background job executions grouped by result.',
      registers: [this.register],
      labelNames: ['job', 'result'],
    });

    this.jobDurationHistogram = new Histogram({
      name: 'background_job_duration_seconds',
      help: 'Execution time of background jobs in seconds.',
      registers: [this.register],
      buckets: [0.05, 0.1, 0.5, 1, 2, 5, 10, 30, 60],
      labelNames: ['job', 'result'],
    });
  }

  get contentType(): string {
    return this.register.contentType;
  }

  async getMetricsSnapshot(): Promise<string> {
    return this.register.metrics();
  }

  recordBookingCreated(channel: BookingChannel): void {
    this.bookingsCreatedCounter.inc({ channel });
  }

  recordBookingStatusTransition(params: {
    from: BookingStatus | null;
    to: BookingStatus;
    trigger: BookingStatusTrigger;
  }): void {
    this.bookingStatusTransitionCounter.inc({
      from: params.from ?? 'NONE',
      to: params.to,
      trigger: params.trigger,
    });
  }

  recordBookingEscalations(count: number, cause = 'reconciliation_timeout'): void {
    if (count <= 0) {
      return;
    }

    this.bookingEscalationsCounter.inc({ cause }, count);
  }

  recordEmailDispatch(template: string, result: EmailDispatchResult): void {
    this.emailDispatchCounter.inc({ template, result });
  }

  startJobTimer(jobName: string): (result: JobResult) => void {
    const endTimer = this.jobDurationHistogram.startTimer({ job: jobName });
    return (result: JobResult) => {
      endTimer({ result });
      this.jobRunsCounter.inc({ job: jobName, result });
    };
  }

  recordJobSkipped(jobName: string): void {
    this.jobRunsCounter.inc({ job: jobName, result: 'skipped' });
  }

  onModuleDestroy(): void {
    // no-op; present for interface compatibility and future extensions
  }
}
