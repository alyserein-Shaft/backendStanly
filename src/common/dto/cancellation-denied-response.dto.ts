import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CancellationDeniedResponseDto {
  @ApiProperty({ example: 'CANCELLATION_DENIED' })
  error!: string;

  @ApiProperty({ description: 'Machine-friendly reason code for the denial.' })
  reason!: string;

  @ApiProperty({ description: 'Human readable explanation of why the cancellation was rejected.' })
  message!: string;

  @ApiPropertyOptional({ description: 'Suggested next steps for the end user.' })
  nextSteps?: string;

  @ApiPropertyOptional({ description: 'Additional context that may help debug the denial.' })
  context?: Record<string, unknown> | null;

  @ApiProperty({ description: 'Timestamp captured when the error was generated.' })
  timestamp!: string;
}
