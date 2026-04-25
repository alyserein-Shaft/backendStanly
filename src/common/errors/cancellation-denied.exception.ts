import { HttpException, HttpStatus } from '@nestjs/common';
import { CancellationDeniedResponseDto } from '../dto/cancellation-denied-response.dto';

export enum CancellationDenialReason {
  STATUS_CONFIRMED = 'STATUS_CONFIRMED',
  STATUS_NOT_ELIGIBLE = 'STATUS_NOT_ELIGIBLE',
  OUTSIDE_CANCELLATION_WINDOW = 'OUTSIDE_CANCELLATION_WINDOW',
  CHANNEL_RESTRICTED = 'CHANNEL_RESTRICTED',
}

export interface CancellationDenialPayload {
  reason: CancellationDenialReason;
  message: string;
  nextSteps?: string;
  context?: Record<string, unknown> | null;
}

export class CancellationDeniedException extends HttpException {
  constructor(payload: CancellationDenialPayload) {
    const response: CancellationDeniedResponseDto = {
      error: 'CANCELLATION_DENIED',
      reason: payload.reason,
      message: payload.message,
      nextSteps: payload.nextSteps,
      context: payload.context ?? null,
      timestamp: new Date().toISOString(),
    };
    super(response, HttpStatus.BAD_REQUEST);
  }
}
