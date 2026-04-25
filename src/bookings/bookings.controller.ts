import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiNotFoundResponse,
  ApiBody,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { BookingResponseDto, BookingStatusHistoryResponseDto } from './dto/booking-response.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SanitizedUser } from '../users/users.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { UpdateBookingStatusDto } from './dto/update-booking-status.dto';
import { BookingsPageDto, ListBookingsQueryDto } from './dto/list-bookings.dto';
import {
  AgencyBookingReportDto,
  AgencyBookingReportQueryDto,
} from './dto/agency-booking-report.dto';
import { CancellationDeniedResponseDto } from '../common/dto/cancellation-denied-response.dto';

@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post()
  @Roles(Role.USER, Role.SUPERADMIN, Role.AGENCY)
  @ApiOperation({
    summary: 'Create a new booking and reserve selected seats',
    description:
      'Creates a booking reservation and locks the selected seat inventory. Traveler bookings (USER role) enter `PENDING_PAYMENT` status and require payment within the configured timeout. Agency-assisted bookings (AGENCY role) skip online payment and await supervisor confirmation. Superadmins can create bookings on behalf of any user.',
  })
  @ApiBody({
    type: CreateBookingDto,
    examples: {
      onlineBooking: {
        summary: 'Online booking (single passenger)',
        description: 'Standard online booking with one seated traveler and an infant.',
        value: {
          tripId: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
          seatIds: ['4d0b2d1b-55da-46a6-a1a9-7d0612088372'],
          passengers: [
            {
              type: 'ADULT',
              name: 'John Smith',
              passportNumberOrIdNumber: 'A12345678',
              files: [
                {
                  type: 'PASSPORT',
                  originalFilename: 'john-passport.jpg',
                  mimeType: 'image/jpeg',
                  base64Content: '<base64-blob>',
                },
              ],
            },
            {
              type: 'INFANT',
              name: 'Emma Smith',
              passportNumberOrIdNumber: 'A12345678',
              files: [
                {
                  type: 'BIRTH_CERTIFICATE',
                  originalFilename: 'emma-birth.pdf',
                  mimeType: 'application/pdf',
                  base64Content: '<base64-blob>',
                },
              ],
            },
          ],
        },
      },
      multiplePassengers: {
        summary: 'Family booking (multiple passengers)',
        description: 'Booking for two adults, one child, and one infant.',
        value: {
          tripId: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
          seatIds: [
            '4d0b2d1b-55da-46a6-a1a9-7d0612088372',
            '823031f7-b043-4d72-9d46-75192ad3c543',
            'd00e5b7a-52de-4b7f-85a4-4f5950d2f288',
          ],
          passengers: [
            {
              type: 'ADULT',
              name: 'Sarah Johnson',
              passportNumberOrIdNumber: 'B98765432',
              files: [],
            },
            {
              type: 'ADULT',
              name: 'Michael Johnson',
              passportNumberOrIdNumber: 'B98765433',
              files: [],
            },
            {
              type: 'CHILDREN',
              name: 'Emily Johnson',
              passportNumberOrIdNumber: 'B98765434',
              files: [],
            },
            {
              type: 'INFANT',
              name: 'Mia Johnson',
              passportNumberOrIdNumber: 'B98765435',
              files: [],
            },
          ],
        },
      },
      agencyOfflineBooking: {
        summary: 'Agency offline booking with partial cash collection',
        description:
          'Offline booking captured by an agency representative. Only the offline object is accepted for agency/superadmin roles.',
        value: {
          tripId: 'c3d4e5f6-a7b8-9012-cdef-234567890123',
          seatIds: [
            'a54ef7c1-6d8a-4a21-9f58-81a7b4e6267d',
            'b13a75f2-0e36-4c30-96d4-6f1f6b6ba141',
          ],
          passengers: [
            {
              type: 'ADULT',
              name: 'Omar Farouk',
              passportNumberOrIdNumber: 'EG44556677',
              files: [],
            },
            {
              type: 'ADULT',
              name: 'Laila Farouk',
              passportNumberOrIdNumber: 'EG44556678',
              files: [],
            },
          ],
          offline: {
            paidAmount: 1750,
            remainingAmount: 725,
            paymentMethod: 'CASH',
          },
        },
      },
    },
  })
  @ApiCreatedResponse({
    type: BookingResponseDto,
    description: 'Booking successfully created and seats reserved',
    schema: {
      example: {
        id: 'd4e5f6a7-b8c9-0123-def1-234567890123',
        referenceCode: 'BK-1N7X2M9-A4F',
        status: 'ADMIN_REVIEW',
        channel: 'AGENCY_PORTAL',
        totalAmount: 2475,
        currency: 'USD',
        seatCount: 2,
        infantCount: 0,
        infantTotalAmount: 0,
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        tripId: 'c3d4e5f6-a7b8-9012-cdef-234567890123',
        travelerName: 'Hassan Ali',
        travelerEmail: 'hassan.ali@example.com',
        travelerPhone: '+201155512345',
        offlineReference: 'CASH-DEPOSIT-77881',
        agencyNotes: 'Collected passports and cash deposit at Tahrir branch.',
        offline: {
          paidAmount: 1750,
          remainingAmount: 725,
          paymentMethod: 'CASH',
        },
        passengers: [
          {
            name: 'Omar Farouk',
            type: 'ADULT',
            passportNumberOrIdNumber: 'EG44556677',
            files: [
              {
                id: 'f1b2c3d4-e5f6-7890-abcd-ef1234567890',
                type: 'PASSPORT',
                originalFilename: 'omar-passport.jpg',
                mimeType: 'image/jpeg',
                size: 245678,
                description: null,
                createdAt: '2025-10-02T14:30:00.000Z',
              },
            ],
          },
          {
            name: 'Laila Farouk',
            type: 'ADULT',
            passportNumberOrIdNumber: 'EG44556678',
            files: [],
          },
        ],
        seats: [
          {
            seatNumber: '2C',
            effectivePrice: 1237.5,
          },
          {
            seatNumber: '2D',
            effectivePrice: 1237.5,
          },
        ],
        trip: {
          id: 'c3d4e5f6-a7b8-9012-cdef-234567890123',
          airlineName: 'Nile Air',
          origin: 'CAI',
          destination: 'SSH',
          departureTime: '2025-12-01T09:00:00.000Z',
          arrivalTime: '2025-12-01T10:10:00.000Z',
          infantPrice: 49.99,
        },
        statusHistory: [
          {
            id: 'b85f9cc1-d245-4b73-985c-8cf1f8b2d982',
            bookingId: 'd4e5f6a7-b8c9-0123-def1-234567890123',
            previousStatus: null,
            status: 'ADMIN_REVIEW',
            trigger: 'SYSTEM',
            note: 'Offline booking captured; awaiting supervisor confirmation.',
            actor: {
              id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
              email: 'agency@example.com',
              name: 'Tahrir Agency Desk',
              role: 'AGENCY',
            },
            createdAt: '2025-10-02T14:30:00.000Z',
          },
        ],
        latestSupervisorNote: null,
        createdAt: '2025-10-02T14:30:00.000Z',
        updatedAt: '2025-10-02T14:30:00.000Z',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid input data or seat already reserved',
    schema: {
      example: {
        statusCode: 400,
        message: 'Seat 10B is not available on this trip.',
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Trip not found',
    schema: {
      example: {
        statusCode: 404,
        message: 'Trip not found.',
      },
    },
  })
  create(
    @CurrentUser() user: SanitizedUser,
    @Body() dto: CreateBookingDto,
  ): Promise<BookingResponseDto> {
    return this.bookingsService.create(user, dto);
  }

  @Get()
  @Roles(Role.USER, Role.SUPERADMIN, Role.AGENCY)
  @ApiOperation({
    summary: 'List bookings for the current user or all bookings for superadmins.',
    description:
      'Travelers see their own reservations, agencies see bookings they captured offline, and superadmins receive a platform-wide ledger for operations.',
  })
  @ApiOkResponse({ type: BookingsPageDto })
  list(
    @CurrentUser() user: SanitizedUser,
    @Query() query: ListBookingsQueryDto,
  ): Promise<BookingsPageDto> {
    return this.bookingsService.findAll(user, query);
  }

  @Get('agency/report')
  @Roles(Role.AGENCY, Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Agency operations snapshot with supervisor notes.',
    description:
      'Surfaces agency bookings captured offline, including supervisor annotations and aggregated totals. Superadmins may filter by agency.',
  })
  @ApiOkResponse({ type: AgencyBookingReportDto })
  agencyReport(
    @CurrentUser() user: SanitizedUser,
    @Query() query: AgencyBookingReportQueryDto,
  ): Promise<AgencyBookingReportDto> {
    return this.bookingsService.getAgencyReport(user, query);
  }

  @Get(':id')
  @Roles(Role.USER, Role.SUPERADMIN, Role.AGENCY)
  @ApiOperation({
    summary: 'Retrieve booking details by identifier.',
    description:
      'Returns the full booking payload, including trip summary, seats, and current status. ' +
      'Use after creation or status updates to refresh client-side state.',
  })
  @ApiOkResponse({ type: BookingResponseDto })
  getById(
    @CurrentUser() user: SanitizedUser,
    @Param('id', ParseUUIDPipe) bookingId: string,
  ): Promise<BookingResponseDto> {
    return this.bookingsService.findOne(user, bookingId);
  }

  @Get(':id/status-history')
  @Roles(Role.USER, Role.SUPERADMIN, Role.AGENCY)
  @ApiOperation({
    summary: 'Retrieve the chronological status changes for a booking.',
    description:
      'Provides an audit trail of user, admin, and system-driven transitions. Ideal for customer support and traveler-facing timelines.',
  })
  @ApiOkResponse({ type: [BookingStatusHistoryResponseDto] })
  getStatusHistory(
    @CurrentUser() user: SanitizedUser,
    @Param('id', ParseUUIDPipe) bookingId: string,
  ): Promise<BookingStatusHistoryResponseDto[]> {
    return this.bookingsService.listStatusHistory(user, bookingId);
  }

  @Patch(':id/status')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Superadmin-only manual booking status transition with notes.',
    description:
      'Allows operations staff to move bookings between workflow stages (e.g. review → confirmed) while appending a note relayed to the traveler.',
  })
  @ApiOkResponse({ type: BookingResponseDto })
  updateStatus(
    @CurrentUser() user: SanitizedUser,
    @Param('id', ParseUUIDPipe) bookingId: string,
    @Body() dto: UpdateBookingStatusDto,
  ): Promise<BookingResponseDto> {
    return this.bookingsService.updateStatus(user, bookingId, dto);
  }

  @Patch(':id/cancel')
  @Roles(Role.USER, Role.SUPERADMIN, Role.AGENCY)
  @ApiOperation({
    summary: 'Cancel a booking and release reserved seats.',
    description:
      'Lets travelers, agencies, or superadmins void eligible bookings, freeing seat inventory and recording the action in the status history.',
  })
  @ApiBadRequestResponse({
    description: 'Cancellation denied based on current booking workflow state.',
    type: CancellationDeniedResponseDto,
  })
  @ApiOkResponse({ type: BookingResponseDto })
  cancel(
    @CurrentUser() user: SanitizedUser,
    @Param('id', ParseUUIDPipe) bookingId: string,
  ): Promise<BookingResponseDto> {
    return this.bookingsService.cancel(user, bookingId);
  }
}
