import { ApiProperty } from '@nestjs/swagger';
import {
  BookingChannel,
  BookingDocumentType,
  BookingStatus,
  BookingStatusTrigger,
  PassengerType,
  Role,
  SeatClass,
  SeatPosition,
} from '@prisma/client';

export class BookingSeatResponseDto {
  @ApiProperty({ description: 'Unique identifier for the booking seat record.' })
  id!: string;

  @ApiProperty({ description: 'Identifier of the underlying trip seat.' })
  tripSeatId!: string;

  @ApiProperty({ description: 'Seat label presented to the traveler.', example: '12A' })
  seatNumber!: string;

  @ApiProperty({ enum: SeatClass })
  seatClass!: SeatClass;

  @ApiProperty({ enum: SeatPosition })
  position!: SeatPosition;

  @ApiProperty({ required: false, description: 'Specific seat price if defined.' })
  seatPrice?: number | null;

  @ApiProperty({ description: 'Final amount charged for the seat.' })
  effectivePrice!: number;
}

export class BookingTripSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  airlineName!: string;

  @ApiProperty()
  origin!: string;

  @ApiProperty()
  destination!: string;

  @ApiProperty()
  departureTime!: Date;

  @ApiProperty()
  arrivalTime!: Date;

  @ApiProperty()
  infantPrice!: number;
}

export class BookingStatusHistoryActorDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: Role })
  role!: Role;
}

export class BookingStatusHistoryResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  bookingId!: string;

  @ApiProperty({ required: false, enum: BookingStatus })
  previousStatus?: BookingStatus | null;

  @ApiProperty({ enum: BookingStatus })
  status!: BookingStatus;

  @ApiProperty({ enum: BookingStatusTrigger })
  trigger!: BookingStatusTrigger;

  @ApiProperty({ required: false, description: 'Additional context for the status change.' })
  note?: string | null;

  @ApiProperty({ required: false, type: BookingStatusHistoryActorDto })
  actor?: BookingStatusHistoryActorDto | null;

  @ApiProperty()
  createdAt!: Date;
}

export class BookingSupervisorNoteDto {
  @ApiProperty({
    description: 'Note left by an administrator during manual review.',
    required: false,
  })
  note?: string | null;

  @ApiProperty({ description: 'Timestamp of the supervisor update.' })
  createdAt!: Date;

  @ApiProperty({
    description: 'Administrator responsible for the note.',
    required: false,
    type: BookingStatusHistoryActorDto,
  })
  supervisor?: BookingStatusHistoryActorDto | null;
}

export class BookingPassengerResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: PassengerType })
  type!: PassengerType;

  @ApiProperty({ description: 'Full name composed from first and last names.' })
  name!: string;

  @ApiProperty({ required: false, description: 'Alias of passportNumber for legacy clients.' })
  passportNumberOrIdNumber?: string | null;

  @ApiProperty({ type: () => [BookingPassengerFileResponseDto] })
  files!: BookingPassengerFileResponseDto[];
}

export class BookingPassengerFileResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: BookingDocumentType })
  type!: BookingDocumentType;

  @ApiProperty()
  originalFilename!: string;

  @ApiProperty()
  mimeType!: string;

  @ApiProperty({ description: 'Relative URL to download this passenger attachment.' })
  downloadUrl!: string;

  @ApiProperty()
  size!: number;

  @ApiProperty({ required: false })
  description?: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class BookingOfflinePaymentResponseDto {
  @ApiProperty({ description: 'Amount captured offline prior to supervisor review.' })
  paidAmount!: number;

  @ApiProperty({ description: 'Outstanding balance that remains to be collected offline.' })
  remainingAmount!: number;

  @ApiProperty({ description: 'Instrument used for the offline payment.' })
  paymentMethod!: string;
}

export class BookingResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  referenceCode!: string;

  @ApiProperty({ enum: BookingStatus })
  status!: BookingStatus;

  @ApiProperty()
  totalAmount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({ description: 'Number of seats reserved within this booking.' })
  seatCount!: number;

  @ApiProperty({ description: 'Number of infants traveling without dedicated seats.' })
  infantCount!: number;

  @ApiProperty({ description: 'Total infant fare collected for this booking.' })
  infantTotalAmount!: number;

  @ApiProperty()
  userId!: string;

  @ApiProperty({ enum: BookingChannel })
  channel!: BookingChannel;

  @ApiProperty({ required: false })
  travelerName?: string | null;

  @ApiProperty({ required: false })
  travelerEmail?: string | null;

  @ApiProperty({ required: false })
  travelerPhone?: string | null;

  @ApiProperty({ required: false })
  offlineReference?: string | null;

  @ApiProperty({ required: false })
  agencyNotes?: string | null;

  @ApiProperty({
    required: false,
    description: 'Offline payment summary captured by an agency or superadmin.',
    type: () => BookingOfflinePaymentResponseDto,
  })
  offline?: BookingOfflinePaymentResponseDto | null;

  @ApiProperty()
  tripId!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ type: BookingTripSummaryDto })
  trip!: BookingTripSummaryDto;

  @ApiProperty({ type: [BookingSeatResponseDto] })
  seats!: BookingSeatResponseDto[];

  @ApiProperty({ type: [BookingStatusHistoryResponseDto] })
  statusHistory!: BookingStatusHistoryResponseDto[];

  @ApiProperty({ type: BookingSupervisorNoteDto, required: false })
  latestSupervisorNote?: BookingSupervisorNoteDto | null;

  @ApiProperty({ type: [BookingPassengerResponseDto] })
  passengers!: BookingPassengerResponseDto[];
}
