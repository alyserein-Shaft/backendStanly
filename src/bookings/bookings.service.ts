import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  BookingChannel,
  BookingDocumentType,
  BookingStatus,
  BookingStatusTrigger,
  PassengerType,
  Role,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBookingDto, CreateBookingPassengerDto } from './dto/create-booking.dto';
import { BookingResponseDto, BookingStatusHistoryResponseDto } from './dto/booking-response.dto';
import { UpdateBookingStatusDto } from './dto/update-booking-status.dto';
import { SanitizedUser } from '../users/users.service';
import { EmailService } from '../notifications/email.service';
import {
  BookingsPageDto,
  BookingsSummaryDto,
  BookingStatusCountDto,
  ListBookingsQueryDto,
} from './dto/list-bookings.dto';
import {
  AgencyBookingReportDto,
  AgencyBookingReportQueryDto,
  AgencyBookingReportRowDto,
  AgencyBookingReportSummaryDto,
} from './dto/agency-booking-report.dto';
import { PaginationDefaults } from '../common/dto/pagination.dto';
import { MetricsService } from '../monitoring/metrics.service';
import {
  CancellationDeniedException,
  CancellationDenialReason,
} from '../common/errors/cancellation-denied.exception';
import { StorageService } from '../storage/storage.service';
import { buildBookingDocumentDownloadUrl } from './utils/document-url.util';

const BOOKING_ACTOR_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
} as const;

const BOOKING_TRIP_SELECT = {
  id: true,
  airlineName: true,
  origin: true,
  destination: true,
  departureTime: true,
  arrivalTime: true,
  availableSeats: true,
  totalSeats: true,
  infantPrice: true,
} as const;

const BOOKING_PASSENGER_INCLUDE = {
  bookingSeat: {
    select: {
      id: true,
      seatNumber: true,
    },
  },
  documents: {
    orderBy: { createdAt: 'asc' },
  },
} as const;

const BOOKING_INCLUDE = {
  seats: true,
  trip: { select: BOOKING_TRIP_SELECT },
  statusHistory: {
    include: {
      actor: { select: BOOKING_ACTOR_SELECT },
    },
    orderBy: { createdAt: 'asc' },
  },
  user: { select: BOOKING_ACTOR_SELECT },
  passengers: {
    include: BOOKING_PASSENGER_INCLUDE,
    orderBy: { createdAt: 'asc' },
  },
} as const;

const AGENCY_REPORT_INCLUDE = {
  trip: { select: BOOKING_TRIP_SELECT },
  statusHistory: {
    where: { trigger: BookingStatusTrigger.ADMIN },
    orderBy: { createdAt: 'desc' },
    take: 1,
    include: {
      actor: { select: BOOKING_ACTOR_SELECT },
    },
  },
  user: { select: BOOKING_ACTOR_SELECT },
} satisfies Prisma.BookingInclude;

type BookingWithRelations = Prisma.BookingGetPayload<{ include: typeof BOOKING_INCLUDE }>;

type PassengerFileSummary = {
  id: string;
  type: BookingDocumentType;
  originalFilename: string;
  mimeType: string;
  size: number;
  description: string | null;
  createdAt: Date;
};

const ADMIN_STATUS_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  [BookingStatus.PENDING_PAYMENT]: [BookingStatus.CANCELLED, BookingStatus.ADMIN_REVIEW],
  [BookingStatus.PAYMENT_SUBMITTED]: [
    BookingStatus.ADMIN_REVIEW,
    BookingStatus.CONFIRMED,
    BookingStatus.REJECTED,
  ],
  [BookingStatus.ADMIN_REVIEW]: [
    BookingStatus.CONFIRMED,
    BookingStatus.REJECTED,
    BookingStatus.CANCELLED,
  ],
  [BookingStatus.CONFIRMED]: [BookingStatus.CANCELLED],
  [BookingStatus.REJECTED]: [],
  [BookingStatus.CANCELLED]: [],
};

const RELEASE_SEAT_STATUSES = new Set<BookingStatus>([
  BookingStatus.CANCELLED,
  BookingStatus.REJECTED,
]);
@Injectable()
export class BookingsService {
  private static readonly MAX_INLINE_FILE_BYTES = 10 * 1024 * 1024;

  private static readonly MAX_INLINE_FILE_TOTAL_BYTES = 20 * 1024 * 1024;

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly metrics: MetricsService,
    private readonly storage: StorageService,
  ) {}

  async create(user: SanitizedUser, dto: CreateBookingDto): Promise<BookingResponseDto> {
    if (!dto.seatIds.length) {
      throw new BadRequestException('At least one seat must be selected.');
    }

    const seatIds = [...new Set(dto.seatIds)];

    if (seatIds.length !== dto.seatIds.length) {
      throw new BadRequestException('Duplicate seat selections are not allowed.');
    }

    if (!dto.passengers?.length) {
      throw new BadRequestException('At least one passenger must be provided.');
    }

    const passengers = dto.passengers;
    const seatAssignmentByIndex = new Map<number, string | null>();
    const passengersRequiringSeats = passengers.filter(
      (passenger) => this.normalizePassengerType(passenger.type) !== PassengerType.INFANT,
    );

    if (passengersRequiringSeats.length !== seatIds.length) {
      throw new BadRequestException('Each reserved seat must be assigned to exactly one passenger.');
    }

    let nextSeatIndex = 0;
    passengers.forEach((passenger, index) => {
      const passengerType = this.normalizePassengerType(passenger.type);

      if (passengerType === PassengerType.INFANT) {
        seatAssignmentByIndex.set(index, null);
        return;
      }

      const seatId = seatIds[nextSeatIndex++] ?? null;

      if (!seatId) {
        throw new BadRequestException('Unable to automatically assign a seat for every passenger.');
      }

      seatAssignmentByIndex.set(index, seatId);
    });

  const isAgency = user.role === Role.AGENCY;
  const isSupervisorActor = user.role === Role.SUPERADMIN;
  const isOfflineActor = isAgency || isSupervisorActor;

    const normalize = (value?: string | null): string | null => {
      if (!value) {
        return null;
      }

      const trimmed = value.trim();
      return trimmed.length ? trimmed : null;
    };

    if (isOfflineActor) {
      if (!dto.travelerName?.trim()) {
        throw new BadRequestException('Traveler name is required for agency-assisted bookings.');
      }

      if (!dto.travelerEmail && !dto.travelerPhone) {
        throw new BadRequestException('Provide an email or phone number for the traveler contact.');
      }
    }

    const booking = await this.prisma.$transaction(
      async (tx) => {
        const trip = await tx.trip.findUnique({ where: { id: dto.tripId } });

        if (!trip) {
          throw new NotFoundException('Trip not found.');
        }

        if (trip.availableSeats < seatIds.length) {
          throw new BadRequestException('Not enough seats remaining for this trip.');
        }

        const seats = await tx.tripSeat.findMany({
          where: {
            id: { in: seatIds },
            tripId: dto.tripId,
          },
        });

        if (seats.length !== seatIds.length) {
          throw new BadRequestException('One or more seats are invalid for this trip.');
        }

        if (seats.some((seat) => !seat.isAvailable)) {
          throw new BadRequestException('One or more selected seats are no longer available.');
        }

        const seatRecords = seats.map((seat) => {
          const seatPriceDecimal = seat.seatPrice ?? trip.basePrice.add(seat.priceAdjustment);
          return {
            tripSeatId: seat.id,
            seatNumber: seat.seatNumber,
            seatClass: seat.seatClass,
            position: seat.position,
            seatPrice: seat.seatPrice,
            effectivePrice: seatPriceDecimal,
          };
        });

        const seatSubtotal = seatRecords.reduce(
          (acc, seat) => acc.add(seat.effectivePrice),
          new Prisma.Decimal(0),
        );

        const infantCount = passengers.filter(
          (passenger) => this.normalizePassengerType(passenger.type) === PassengerType.INFANT,
        ).length;
        const infantTotal = infantCount ? trip.infantPrice.mul(infantCount) : new Prisma.Decimal(0);

        const totalAmount = seatSubtotal.add(infantTotal);

        await tx.trip.update({
          where: { id: trip.id },
          data: { availableSeats: { decrement: seatRecords.length } },
        });

        await tx.tripSeat.updateMany({
          where: { id: { in: seatIds } },
          data: { isAvailable: false },
        });

        const created = await tx.booking.create({
          data: {
            referenceCode: await this.generateReferenceCode(tx),
            userId: user.id,
            tripId: trip.id,
            status: isOfflineActor ? BookingStatus.ADMIN_REVIEW : BookingStatus.PENDING_PAYMENT,
            currency: trip.currency,
            seatCount: seatRecords.length,
            infantCount,
            infantTotalAmount: infantTotal,
            totalAmount,
            channel:
              isOfflineActor ? BookingChannel.AGENCY_PORTAL : BookingChannel.TRAVELER_PORTAL,
            travelerName: null,
            travelerEmail: null,
            travelerPhone: null,
            offlineReference: null,
            agencyNotes: null,
            offlinePaidAmount:
              isOfflineActor && dto.offline?.paidAmount !== undefined
                ? new Prisma.Decimal(dto.offline.paidAmount)
                : null,
            offlineRemainingAmount:
              isOfflineActor && dto.offline?.remainingAmount !== undefined
                ? new Prisma.Decimal(dto.offline.remainingAmount)
                : null,
            offlinePaymentMethod:
              isOfflineActor && dto.offline?.paymentMethod ? dto.offline.paymentMethod : null,
            seats: {
              create: seatRecords.map((seat) => ({
                tripSeatId: seat.tripSeatId,
                seatNumber: seat.seatNumber,
                seatClass: seat.seatClass,
                position: seat.position,
                seatPrice: seat.seatPrice ?? null,
                effectivePrice: seat.effectivePrice,
              })),
            },
          },
        });

        const bookingSeats = await tx.bookingSeat.findMany({
          where: { bookingId: created.id },
          select: {
            id: true,
            tripSeatId: true,
          },
        });

        const bookingSeatLookup = new Map<string, string>(
          bookingSeats.map((seat) => [seat.tripSeatId, seat.id]),
        );

        const pendingPassengerFiles: Array<
          Array<{
            buffer: Buffer;
            dto: NonNullable<CreateBookingPassengerDto['files']>[number];
            fieldPath: string;
          }>
        > = [];

        let accumulatedFileBytes = 0;

        passengers.forEach((passenger, passengerIndex) => {
          const passengerFiles: Array<{
            buffer: Buffer;
            dto: NonNullable<CreateBookingPassengerDto['files']>[number];
            fieldPath: string;
          }> = [];

          (passenger.files ?? []).forEach((fileDto, fileIndex) => {
            const fieldPath = `passengers[${passengerIndex}].files[${fileIndex}]`;
            const buffer = this.decodeInlineDocument(fileDto.base64Content, `${fieldPath}.base64Content`);

            if (!buffer.length) {
              throw new BadRequestException(`${fieldPath}.base64Content must not be empty.`);
            }

            if (buffer.length > BookingsService.MAX_INLINE_FILE_BYTES) {
              throw new BadRequestException(
                `${fieldPath} exceeds the 10MB inline file limit. Consider uploading separately via the documents API.`,
              );
            }

            accumulatedFileBytes += buffer.length;

            if (accumulatedFileBytes > BookingsService.MAX_INLINE_FILE_TOTAL_BYTES) {
              throw new BadRequestException(
                'Combined inline passenger files exceed the 20MB limit for a single booking request.',
              );
            }

            passengerFiles.push({ buffer, dto: fileDto, fieldPath });
          });

          pendingPassengerFiles.push(passengerFiles);
        });

        for (const [index, passenger] of passengers.entries()) {
          const passengerType = this.normalizePassengerType(passenger.type);
          const { firstName, lastName } = this.splitPassengerName(
            passenger.name,
            `passengers[${index}].name`,
          );
          const passportNumber = this.normalizeRequiredPassengerField(
            passenger.passportNumberOrIdNumber,
            `passengers[${index}].passportNumberOrIdNumber`,
          );
          const seatId = passengerType === PassengerType.INFANT ? null : seatAssignmentByIndex.get(index) ?? null;
          const bookingSeatId = seatId ? bookingSeatLookup.get(seatId) ?? null : null;

          if (seatId && !bookingSeatId) {
            throw new BadRequestException('Unable to match passenger to reserved seat.');
          }

          const createdPassenger = await tx.bookingPassenger.create({
            data: {
              bookingId: created.id,
              bookingSeatId,
              type: passengerType,
              firstName,
              lastName,
              dateOfBirth: null,
              nationality: null,
              passportNumber,
              passportExpiry: null,
            },
          });

          const passengerFiles = pendingPassengerFiles[index] ?? [];

          for (const file of passengerFiles) {
            const normalizedFilename = this.normalizeRequiredDocumentField(
              file.dto.originalFilename,
              `${file.fieldPath}.originalFilename`,
            );
            const normalizedMimeType = this.normalizeRequiredDocumentField(
              file.dto.mimeType,
              `${file.fieldPath}.mimeType`,
            );
            const description = normalize(file.dto.description ?? null);

            const storageResult = await this.storage.saveBookingDocumentBuffer(created.id, {
              originalFilename: normalizedFilename,
              buffer: file.buffer,
            });

            const fileData = {
              bookingId: created.id,
              bookingPassengerId: createdPassenger.id,
              uploadedByUserId: user.id,
              type: file.dto.type ?? BookingDocumentType.OTHER,
              originalFilename: normalizedFilename,
              mimeType: normalizedMimeType,
              size: file.buffer.length,
              storageKey: storageResult.storageKey,
              description,
            } as unknown as Prisma.BookingDocumentUncheckedCreateInput;

            await tx.bookingDocument.create({ data: fileData });
          }
        }

        await this.recordStatusChange(tx, {
          bookingId: created.id,
          previousStatus: null,
          newStatus: isOfflineActor ? BookingStatus.ADMIN_REVIEW : BookingStatus.PENDING_PAYMENT,
          trigger: isOfflineActor ? BookingStatusTrigger.SYSTEM : BookingStatusTrigger.USER,
          actorUserId: user.id,
          note: isOfflineActor
            ? 'Offline booking captured; awaiting supervisor confirmation.'
            : 'Booking created and awaiting payment.',
        });

        return this.loadBooking(tx, created.id);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const creationTrigger = booking.channel === BookingChannel.AGENCY_PORTAL
      ? BookingStatusTrigger.SYSTEM
      : BookingStatusTrigger.USER;
    this.metrics.recordBookingCreated(booking.channel);
    this.metrics.recordBookingStatusTransition({
      from: null,
      to: booking.status,
      trigger: creationTrigger,
    });

  if (booking.channel === BookingChannel.AGENCY_PORTAL && booking.user?.role === Role.AGENCY) {
      await this.emailService.sendAgencyBookingCapturedEmail({
        agencyName: booking.user?.name,
        agencyEmail: booking.user?.email,
        bookingReference: booking.referenceCode,
        travelerName: booking.travelerName,
        travelerEmail: booking.travelerEmail,
        travelerPhone: booking.travelerPhone,
        trip: {
          airlineName: booking.trip.airlineName,
          origin: booking.trip.origin,
          destination: booking.trip.destination,
          departureTime: booking.trip.departureTime,
          arrivalTime: booking.trip.arrivalTime,
        },
      });
    }

    return this.toResponseDto(booking);
  }

  async findAll(user: SanitizedUser, query: ListBookingsQueryDto): Promise<BookingsPageDto> {
    const page = query.page ?? PaginationDefaults.DEFAULT_PAGE;
    const pageSize = query.pageSize ?? PaginationDefaults.DEFAULT_PAGE_SIZE;
    const skip = (page - 1) * pageSize;

    const { fromDate, toDate } = this.resolveDateRange(query.fromDate, query.toDate);

    const andClauses: Prisma.BookingWhereInput[] = [];
    const summaryAndClauses: Prisma.BookingWhereInput[] = [];

    if (user.role !== Role.SUPERADMIN) {
      const ownershipClause: Prisma.BookingWhereInput = { userId: user.id };
      andClauses.push(ownershipClause);
      summaryAndClauses.push(ownershipClause);
    }

    if (query.agencyId && user.role === Role.SUPERADMIN) {
      const agencyClause: Prisma.BookingWhereInput = { userId: query.agencyId };
      andClauses.push(agencyClause);
      summaryAndClauses.push(agencyClause);
    }

    if (query.channel) {
      const channelClause: Prisma.BookingWhereInput = { channel: query.channel };
      andClauses.push(channelClause);
      summaryAndClauses.push(channelClause);
    }

    if (query.reference) {
      const clause: Prisma.BookingWhereInput = {
        referenceCode: { contains: query.reference, mode: 'insensitive' },
      };
      andClauses.push(clause);
      summaryAndClauses.push(clause);
    }

    if (query.travelerEmail) {
      const clause: Prisma.BookingWhereInput = {
        travelerEmail: { contains: query.travelerEmail, mode: 'insensitive' },
      };
      andClauses.push(clause);
      summaryAndClauses.push(clause);
    }

    if (query.travelerPhone) {
      const clause: Prisma.BookingWhereInput = {
        travelerPhone: { contains: query.travelerPhone, mode: 'insensitive' },
      };
      andClauses.push(clause);
      summaryAndClauses.push(clause);
    }

    if (query.travelerName) {
      const clause: Prisma.BookingWhereInput = {
        travelerName: { contains: query.travelerName, mode: 'insensitive' },
      };
      andClauses.push(clause);
      summaryAndClauses.push(clause);
    }

    if (fromDate || toDate) {
      const createdAtClause: Prisma.BookingWhereInput = {
        createdAt: {
          ...(fromDate ? { gte: fromDate } : {}),
          ...(toDate ? { lte: toDate } : {}),
        },
      };
      andClauses.push(createdAtClause);
      summaryAndClauses.push(createdAtClause);
    }

    if (query.search && user.role === Role.SUPERADMIN) {
      const searchValue = query.search.trim();
      if (searchValue.length >= 2) {
        const searchClause: Prisma.BookingWhereInput = {
          OR: [
            { referenceCode: { contains: searchValue, mode: 'insensitive' } },
            { travelerEmail: { contains: searchValue, mode: 'insensitive' } },
            { travelerPhone: { contains: searchValue, mode: 'insensitive' } },
            { travelerName: { contains: searchValue, mode: 'insensitive' } },
          ],
        };
        andClauses.push(searchClause);
        summaryAndClauses.push(searchClause);
      }
    }

    const statusClause = query.status ? { status: query.status } : undefined;
    if (statusClause) {
      andClauses.push(statusClause);
    }

    const where: Prisma.BookingWhereInput = andClauses.length ? { AND: andClauses } : {};
    const summaryWhere: Prisma.BookingWhereInput | undefined = summaryAndClauses.length
      ? { AND: summaryAndClauses }
      : undefined;

    const statusCountQueries = Object.values(BookingStatus).map((status) =>
      this.prisma.booking.count({
        where: {
          ...(summaryWhere ?? {}),
          status,
        },
      }),
    );

    const transactionResults = await this.prisma.$transaction([
      this.prisma.booking.findMany({
        where,
        include: BOOKING_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.booking.count({ where }),
      ...statusCountQueries,
    ]);

    const bookings = transactionResults[0] as BookingWithRelations[];
    const totalItems = transactionResults[1] as number;
    const statusCountsRaw = transactionResults.slice(2) as number[];

    const data = bookings.map((booking) => this.toResponseDto(booking));
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const meta = {
      page,
      pageSize,
      totalItems,
      totalPages,
    };

    const summaryCounts = Object.values(BookingStatus)
      .map((status, index) => ({ status, count: statusCountsRaw[index] ?? 0 }))
      .filter((entry) => entry.count > 0);

    const summary: BookingsSummaryDto | undefined = summaryCounts.length
      ? {
          statusCounts: summaryCounts.map(
            (entry) =>
              ({
                status: entry.status,
                count: entry.count,
              }) satisfies BookingStatusCountDto,
          ),
        }
      : undefined;

    return {
      data,
      meta,
      summary,
    };
  }

  async getAgencyReport(
    user: SanitizedUser,
    query: AgencyBookingReportQueryDto,
  ): Promise<AgencyBookingReportDto> {
    if (user.role !== Role.SUPERADMIN && user.role !== Role.AGENCY) {
      throw new ForbiddenException('Only agencies and superadmins can access the agency report.');
    }

    const page = query.page ?? PaginationDefaults.DEFAULT_PAGE;
    const pageSize = query.pageSize ?? PaginationDefaults.DEFAULT_PAGE_SIZE;
    const skip = (page - 1) * pageSize;

    const { fromDate, toDate } = this.resolveDateRange(query.fromDate, query.toDate);

    const clauses: Prisma.BookingWhereInput[] = [
      { channel: query.channel ?? BookingChannel.AGENCY_PORTAL },
    ];

    if (user.role === Role.AGENCY) {
      clauses.push({ userId: user.id });
    }

    if (user.role === Role.SUPERADMIN && query.agencyId) {
      clauses.push({ userId: query.agencyId });
    }

    if (query.status) {
      clauses.push({ status: query.status });
    }

    if (fromDate || toDate) {
      clauses.push({
        createdAt: {
          ...(fromDate ? { gte: fromDate } : {}),
          ...(toDate ? { lte: toDate } : {}),
        },
      });
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      clauses.push({
        OR: [
          { referenceCode: { contains: term, mode: 'insensitive' } },
          { travelerName: { contains: term, mode: 'insensitive' } },
          { travelerEmail: { contains: term, mode: 'insensitive' } },
          { travelerPhone: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    if (query.minimumSeatCount) {
      clauses.push({ seatCount: { gte: query.minimumSeatCount } });
    }

    const where: Prisma.BookingWhereInput = clauses.length ? { AND: clauses } : {};

    type AgencyReportBooking = Prisma.BookingGetPayload<{ include: typeof AGENCY_REPORT_INCLUDE }>;

    const [
      bookings,
      total,
      pendingReviewCount,
      confirmedCount,
      cancelledCount,
      rejectedCount,
      aggregates,
    ] = await this.prisma.$transaction([
      this.prisma.booking.findMany({
        where,
        include: AGENCY_REPORT_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.booking.count({ where }),
      this.prisma.booking.count({
        where: this.appendStatusFilter(clauses, BookingStatus.ADMIN_REVIEW),
      }),
      this.prisma.booking.count({
        where: this.appendStatusFilter(clauses, BookingStatus.CONFIRMED),
      }),
      this.prisma.booking.count({
        where: this.appendStatusFilter(clauses, BookingStatus.CANCELLED),
      }),
      this.prisma.booking.count({
        where: this.appendStatusFilter(clauses, BookingStatus.REJECTED),
      }),
      this.prisma.booking.aggregate({
        where,
        _sum: {
          totalAmount: true,
          seatCount: true,
        },
      }),
    ]);

    const data: AgencyBookingReportRowDto[] = (bookings as AgencyReportBooking[]).map(
      (booking) => ({
        id: booking.id,
        referenceCode: booking.referenceCode,
        status: booking.status,
        totalAmount: Number(booking.totalAmount),
        currency: booking.currency,
        seatCount: booking.seatCount,
        travelerName: booking.travelerName ?? null,
        travelerEmail: booking.travelerEmail ?? null,
        travelerPhone: booking.travelerPhone ?? null,
        offlineReference: booking.offlineReference ?? null,
        agencyNotes: booking.agencyNotes ?? null,
        offline: this.buildOfflinePaymentSummary(booking),
        createdAt: booking.createdAt,
        latestSupervisorNote:
          this.extractLatestSupervisorNote(
            booking.statusHistory as BookingWithRelations['statusHistory'],
          ) ?? null,
      }),
    );

    const totalGrossAmountDecimal = aggregates._sum.totalAmount ?? new Prisma.Decimal(0);
    const totalSeatCount = aggregates._sum.seatCount ?? 0;

    const summary: AgencyBookingReportSummaryDto = {
      totalBookings: total,
      totalGrossAmount: Number(totalGrossAmountDecimal),
      totalSeatCount,
      pendingReviewCount,
      confirmedCount,
      cancelledCount,
      rejectedCount,
    };

    const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;

    const meta: AgencyBookingReportDto['meta'] = {
      page,
      pageSize,
      totalItems: total,
      totalPages,
    };

    return {
      data,
      meta,
      summary,
    };
  }

  async findOne(user: SanitizedUser, bookingId: string): Promise<BookingResponseDto> {
    const booking = await this.getBookingForUser(user, bookingId);
    return this.toResponseDto(booking);
  }

  async listStatusHistory(
    user: SanitizedUser,
    bookingId: string,
  ): Promise<BookingStatusHistoryResponseDto[]> {
    const booking = await this.getBookingForUser(user, bookingId);
    return this.mapStatusHistory(booking.statusHistory);
  }

  async updateStatus(
    user: SanitizedUser,
    bookingId: string,
    dto: UpdateBookingStatusDto,
  ): Promise<BookingResponseDto> {
    if (user.role !== Role.SUPERADMIN) {
      throw new ForbiddenException('Only super administrators can update booking statuses.');
    }

    let previousStatus: BookingStatus | null = null;

    const updated = await this.prisma.$transaction(
      async (tx) => {
        const current = await this.loadBooking(tx, bookingId);

        if (current.status === dto.status) {
          throw new BadRequestException('Booking already has the requested status.');
        }

        previousStatus = current.status;

        const allowedTransitions = ADMIN_STATUS_TRANSITIONS[current.status] ?? [];
        if (!allowedTransitions.includes(dto.status)) {
          throw new BadRequestException(
            `Transition from ${current.status} to ${dto.status} is not allowed.`,
          );
        }

        if (RELEASE_SEAT_STATUSES.has(dto.status)) {
          await this.releaseSeats(tx, current);
        }

        await tx.booking.update({
          where: { id: bookingId },
          data: { status: dto.status },
        });

        await this.recordStatusChange(tx, {
          bookingId,
          previousStatus: current.status,
          newStatus: dto.status,
          trigger: BookingStatusTrigger.ADMIN,
          actorUserId: user.id,
          note: dto.note,
        });

        return this.loadBooking(tx, bookingId);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (updated.user?.email) {
      await this.emailService.sendBookingStatusUpdateEmail(
        updated.user.email,
        updated.referenceCode,
        updated.status,
        dto.note,
      );
    }

    if (previousStatus) {
      this.metrics.recordBookingStatusTransition({
        from: previousStatus,
        to: updated.status,
        trigger: BookingStatusTrigger.ADMIN,
      });
    }

    return this.toResponseDto(updated);
  }

  async escalatePendingBookingToAdminReview(bookingId: string, note: string): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const current = await this.loadBooking(tx, bookingId);

        if (current.status !== BookingStatus.PENDING_PAYMENT) {
          return;
        }

        await tx.booking.update({
          where: { id: bookingId },
          data: { status: BookingStatus.ADMIN_REVIEW },
        });

        await this.recordStatusChange(tx, {
          bookingId,
          previousStatus: BookingStatus.PENDING_PAYMENT,
          newStatus: BookingStatus.ADMIN_REVIEW,
          trigger: BookingStatusTrigger.SYSTEM,
          note,
        });

        this.metrics.recordBookingStatusTransition({
          from: BookingStatus.PENDING_PAYMENT,
          to: BookingStatus.ADMIN_REVIEW,
          trigger: BookingStatusTrigger.SYSTEM,
        });

        const updated = await this.loadBooking(tx, bookingId);

        if (updated.user?.email) {
          await this.emailService.sendBookingStatusUpdateEmail(
            updated.user.email,
            updated.referenceCode,
            updated.status,
            note,
          );
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async expirePendingBooking(bookingId: string, note: string): Promise<boolean> {
    const updatedBooking = await this.prisma.$transaction(
      async (tx) => {
        const booking = await this.loadBooking(tx, bookingId);

        if (booking.status !== BookingStatus.PENDING_PAYMENT) {
          return null;
        }

        if (booking.seats.length) {
          await this.releaseSeats(tx, booking);
        }

        const updated = await tx.booking.update({
          where: { id: booking.id },
          data: { status: BookingStatus.CANCELLED },
          include: BOOKING_INCLUDE,
        });

        await this.recordStatusChange(tx, {
          bookingId: booking.id,
          previousStatus: booking.status,
          newStatus: BookingStatus.CANCELLED,
          trigger: BookingStatusTrigger.SYSTEM,
          actorUserId: null,
          note,
        });

        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (!updatedBooking) {
      return false;
    }

    this.metrics.recordBookingStatusTransition({
      from: BookingStatus.PENDING_PAYMENT,
      to: BookingStatus.CANCELLED,
      trigger: BookingStatusTrigger.SYSTEM,
    });

    if (updatedBooking.user?.email) {
      await this.emailService.sendBookingStatusUpdateEmail(
        updatedBooking.user.email,
        updatedBooking.referenceCode,
        BookingStatus.CANCELLED,
        note,
      );
    }

    return true;
  }

  async cancel(user: SanitizedUser, bookingId: string): Promise<BookingResponseDto> {
    let previousStatus: BookingStatus | null = null;
    let cancelTrigger: BookingStatusTrigger = BookingStatusTrigger.USER;

    const booking = await this.prisma.$transaction(
      async (tx) => {
        const existing = await this.loadBooking(tx, bookingId);

        this.assertBookingAccess(user, existing);

        if (
          user.role === Role.AGENCY &&
          existing.channel === BookingChannel.AGENCY_PORTAL &&
          existing.status !== BookingStatus.ADMIN_REVIEW
        ) {
          const message =
            existing.status === BookingStatus.CONFIRMED
              ? 'Booking is already confirmed. Please contact support for assistance.'
              : 'Offline booking can no longer be cancelled. Please contact support for assistance.';
          throw new CancellationDeniedException({
            reason:
              existing.status === BookingStatus.CONFIRMED
                ? CancellationDenialReason.STATUS_CONFIRMED
                : CancellationDenialReason.STATUS_NOT_ELIGIBLE,
            message,
            nextSteps: 'Contact operations support to manage confirmed agency bookings.',
            context: {
              bookingId: existing.id,
              status: existing.status,
              channel: existing.channel,
            },
          });
        }

        const isAgencyOfflinePending =
          existing.channel === BookingChannel.AGENCY_PORTAL &&
          existing.status === BookingStatus.ADMIN_REVIEW;

        const canCancel =
          existing.status === BookingStatus.PENDING_PAYMENT ||
          (isAgencyOfflinePending && (user.role === Role.AGENCY || user.role === Role.SUPERADMIN));

        if (!canCancel) {
          throw new CancellationDeniedException({
            reason: CancellationDenialReason.STATUS_NOT_ELIGIBLE,
            message: 'Only pending or offline agency bookings awaiting review can be cancelled.',
            nextSteps: 'Reach out to support to escalate the request.',
            context: {
              bookingId: existing.id,
              status: existing.status,
              channel: existing.channel,
            },
          });
        }

        if (existing.seats.length) {
          await this.releaseSeats(tx, existing);
        }

        await tx.booking.update({
          where: { id: existing.id },
          data: { status: BookingStatus.CANCELLED },
        });

        const note =
          user.role === Role.SUPERADMIN
            ? 'Booking cancelled by an administrator.'
            : user.role === Role.AGENCY
              ? 'Booking cancelled by agency.'
              : 'Booking cancelled by traveler.';

        previousStatus = existing.status;
        cancelTrigger =
          user.role === Role.SUPERADMIN ? BookingStatusTrigger.ADMIN : BookingStatusTrigger.USER;

        await this.recordStatusChange(tx, {
          bookingId: existing.id,
          previousStatus: existing.status,
          newStatus: BookingStatus.CANCELLED,
          trigger: cancelTrigger,
          actorUserId: user.id,
          note,
        });

        return this.loadBooking(tx, existing.id);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (previousStatus) {
      this.metrics.recordBookingStatusTransition({
        from: previousStatus,
        to: BookingStatus.CANCELLED,
        trigger: cancelTrigger,
      });
    }

    return this.toResponseDto(booking);
  }

  private async getBookingForUser(
    user: SanitizedUser,
    bookingId: string,
  ): Promise<BookingWithRelations> {
    const booking = await this.loadBooking(this.prisma, bookingId);
    this.assertBookingAccess(user, booking);
    return booking;
  }

  private assertBookingAccess(user: SanitizedUser, booking: BookingWithRelations): void {
    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this booking.');
    }
  }

  private mapStatusHistory(
    history: BookingWithRelations['statusHistory'],
  ): BookingStatusHistoryResponseDto[] {
    return history.map((entry) => ({
      id: entry.id,
      bookingId: entry.bookingId,
      previousStatus: entry.previousStatus,
      status: entry.newStatus,
      trigger: entry.trigger,
      note: entry.note ?? null,
      actor: entry.actor
        ? {
            id: entry.actor.id,
            email: entry.actor.email,
            name: entry.actor.name,
            role: entry.actor.role,
          }
        : null,
      createdAt: entry.createdAt,
    }));
  }

  private async loadBooking(
    client: Prisma.TransactionClient | PrismaService,
    bookingId: string,
  ): Promise<BookingWithRelations> {
    const booking = await client.booking.findUnique({
      where: { id: bookingId },
      include: BOOKING_INCLUDE,
    });

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    return booking;
  }

  private async releaseSeats(
    tx: Prisma.TransactionClient,
    booking: BookingWithRelations,
  ): Promise<void> {
    const seatIds = booking.seats.map((seat) => seat.tripSeatId);

    if (!seatIds.length) {
      return;
    }

    await tx.tripSeat.updateMany({
      where: { id: { in: seatIds } },
      data: { isAvailable: true },
    });

    const updatedAvailableSeats = Math.min(
      booking.trip.availableSeats + seatIds.length,
      booking.trip.totalSeats,
    );

    await tx.trip.update({
      where: { id: booking.tripId },
      data: { availableSeats: updatedAvailableSeats },
    });
  }

  private async recordStatusChange(
    tx: Prisma.TransactionClient,
    input: {
      bookingId: string;
      previousStatus: BookingStatus | null;
      newStatus: BookingStatus;
      trigger: BookingStatusTrigger;
      actorUserId?: string | null;
      note?: string | null;
    },
  ): Promise<void> {
    await tx.bookingStatusHistory.create({
      data: {
        bookingId: input.bookingId,
        previousStatus: input.previousStatus,
        newStatus: input.newStatus,
        trigger: input.trigger,
        actorUserId: input.actorUserId ?? null,
        note: input.note ?? null,
      },
    });
  }

  private toResponseDto(booking: BookingWithRelations): BookingResponseDto {
    const latestSupervisorNote = this.extractLatestSupervisorNote(booking.statusHistory);

    return {
      id: booking.id,
      referenceCode: booking.referenceCode,
      status: booking.status,
      totalAmount: Number(booking.totalAmount),
      currency: booking.currency,
      seatCount: booking.seatCount,
      infantCount: booking.infantCount,
      infantTotalAmount: Number(booking.infantTotalAmount),
      userId: booking.userId,
      channel: booking.channel,
      travelerName: booking.travelerName ?? null,
      travelerEmail: booking.travelerEmail ?? null,
      travelerPhone: booking.travelerPhone ?? null,
      offlineReference: booking.offlineReference ?? null,
      agencyNotes: booking.agencyNotes ?? null,
      offline: this.buildOfflinePaymentSummary(booking),
      tripId: booking.tripId,
      createdAt: booking.createdAt,
      updatedAt: booking.updatedAt,
      trip: {
        id: booking.trip.id,
        airlineName: booking.trip.airlineName,
        origin: booking.trip.origin,
        destination: booking.trip.destination,
        departureTime: booking.trip.departureTime,
        arrivalTime: booking.trip.arrivalTime,
        infantPrice: Number(booking.trip.infantPrice),
      },
      seats: booking.seats.map((seat) => ({
        id: seat.id,
        tripSeatId: seat.tripSeatId,
        seatNumber: seat.seatNumber,
        seatClass: seat.seatClass,
        position: seat.position,
        seatPrice: seat.seatPrice === null ? null : Number(seat.seatPrice),
        effectivePrice: Number(seat.effectivePrice),
      })),
      statusHistory: this.mapStatusHistory(booking.statusHistory),
      latestSupervisorNote: latestSupervisorNote ?? null,
      passengers: booking.passengers.map((passenger) => ({
        id: passenger.id,
        type: passenger.type,
        name: this.composeFullName(passenger.firstName, passenger.lastName),
        passportNumberOrIdNumber: passenger.passportNumber ?? null,
        files: ((passenger.documents as PassengerFileSummary[] | undefined) ?? []).map((document) => ({
          id: document.id,
          type: document.type,
          originalFilename: document.originalFilename,
          mimeType: document.mimeType,
          downloadUrl: buildBookingDocumentDownloadUrl(booking.id, document.id),
          size: document.size,
          description: document.description ?? null,
          createdAt: document.createdAt,
        })),
      })),
    };
  }

  private extractLatestSupervisorNote(
    history: BookingWithRelations['statusHistory'],
  ): BookingResponseDto['latestSupervisorNote'] {
    if (!history.length) {
      return null;
    }

    const adminEntries = [...history]
      .filter((entry) => entry.trigger === BookingStatusTrigger.ADMIN)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const latest = adminEntries[0];

    if (!latest) {
      return null;
    }

    return {
      note: latest.note ?? null,
      createdAt: latest.createdAt,
      supervisor: latest.actor
        ? {
            id: latest.actor.id,
            email: latest.actor.email,
            name: latest.actor.name,
            role: latest.actor.role,
          }
        : null,
    };
  }

  private buildOfflinePaymentSummary(
    booking: {
      offlinePaidAmount: Prisma.Decimal | null;
      offlineRemainingAmount: Prisma.Decimal | null;
      offlinePaymentMethod: string | null;
    },
  ): BookingResponseDto['offline'] {
    const paid = booking.offlinePaidAmount;
    const remaining = booking.offlineRemainingAmount;
    const method = booking.offlinePaymentMethod;

    if (paid === null && remaining === null && !method) {
      return null;
    }

    return {
      paidAmount: paid === null ? 0 : Number(paid),
      remainingAmount: remaining === null ? 0 : Number(remaining),
      paymentMethod: method ?? '',
    };
  }

  private normalizeRequiredPassengerField(value: string, fieldPath: string): string {
    const trimmed = value?.trim();

    if (!trimmed) {
      throw new BadRequestException(`${fieldPath} must not be empty.`);
    }

    return trimmed;
  }

  private normalizeRequiredDocumentField(value: string, fieldPath: string): string {
    const trimmed = value?.trim();

    if (!trimmed) {
      throw new BadRequestException(`${fieldPath} must not be empty.`);
    }

    return trimmed;
  }

  private decodeInlineDocument(base64Content: string, fieldPath: string): Buffer {
    if (!base64Content) {
      throw new BadRequestException(`${fieldPath} must not be empty.`);
    }

    const sanitized = base64Content.replace(/\s+/g, '');

    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(sanitized) || sanitized.length % 4 !== 0) {
      throw new BadRequestException(`${fieldPath} must contain valid base64 data.`);
    }

    try {
      return Buffer.from(sanitized, 'base64');
    } catch (error) {
      throw new BadRequestException(`${fieldPath} contained invalid base64 content.`);
    }
  }

  private normalizePassengerType(type?: PassengerType | 'CHILDREN'): PassengerType {
    if (!type) {
      return PassengerType.ADULT;
    }

    if (type === 'CHILDREN') {
      return PassengerType.CHILD;
    }

    return type;
  }

  private splitPassengerName(name: string, fieldPath: string): { firstName: string; lastName: string } {
    const normalized = this.normalizeRequiredPassengerField(name, fieldPath);
    const parts = normalized.split(/\s+/).filter((segment) => segment.length);

    if (!parts.length) {
      throw new BadRequestException(`${fieldPath} must not be empty.`);
    }

    const lastName = parts.pop() ?? '';
    const firstName = parts.length ? parts.join(' ') : lastName;

    return { firstName, lastName };
  }

  private composeFullName(firstName?: string | null, lastName?: string | null): string {
    const segments = [firstName, lastName].map((value) => value?.trim()).filter((value) => value && value.length);

    if (!segments.length) {
      return '';
    }

    return segments.join(' ');
  }

  private resolveDateRange(from?: string, to?: string): { fromDate?: Date; toDate?: Date } {
    let fromDate: Date | undefined;
    let toDate: Date | undefined;

    if (from) {
      const parsed = new Date(from);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('fromDate must be a valid ISO 8601 date string.');
      }
      parsed.setUTCHours(0, 0, 0, 0);
      fromDate = parsed;
    }

    if (to) {
      const parsed = new Date(to);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('toDate must be a valid ISO 8601 date string.');
      }
      parsed.setUTCHours(23, 59, 59, 999);
      toDate = parsed;
    }

    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('fromDate cannot be later than toDate.');
    }

    return { fromDate, toDate };
  }

  private appendStatusFilter(
    baseClauses: Prisma.BookingWhereInput[],
    status: BookingStatus,
  ): Prisma.BookingWhereInput {
    if (!baseClauses.length) {
      return { status };
    }

    return { AND: [...baseClauses, { status }] };
  }

  private async generateReferenceCode(tx: Prisma.TransactionClient): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = `BK-${Date.now().toString(36).toUpperCase()}-${randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;

      const existing = await tx.booking.findUnique({ where: { referenceCode: candidate } });
      if (!existing) {
        return candidate;
      }
    }

    throw new Error('Failed to generate a unique booking reference.');
  }
}
