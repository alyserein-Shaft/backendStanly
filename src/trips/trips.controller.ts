import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Patch, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { TripsService } from './trips.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { TripResponseDto } from './dto/trip-response.dto';
import { UpdateTripDto } from './dto/update-trip.dto';
import { TripSearchQueryDto } from './dto/trip-search-query.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('trips')
@Controller('trips')
export class TripsController {
  constructor(private readonly tripsService: TripsService) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: 'Search and list available trips',
    description:
      'Public catalogue endpoint for browsing flight itineraries. Supports filtering by origin, destination, dates, price range, airline, and direction. Perfect for building landing pages and search results before user authentication.',
  })
  @ApiQuery({
    name: 'from',
    required: false,
    description: 'Origin city or airport (case-insensitive search)',
    example: 'Cairo',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    description: 'Destination city or airport (case-insensitive search)',
    example: 'Dubai',
  })
  @ApiQuery({
    name: 'direction',
    required: false,
    enum: ['OUTBOUND', 'INBOUND'],
    description: 'Flight direction',
  })
  @ApiQuery({
    name: 'departureFrom',
    required: false,
    description: 'Earliest departure time (ISO 8601)',
    example: '2025-10-15T00:00:00.000Z',
  })
  @ApiQuery({
    name: 'departureTo',
    required: false,
    description: 'Latest departure time (ISO 8601)',
    example: '2025-10-20T23:59:59.000Z',
  })
  @ApiQuery({
    name: 'arrivalFrom',
    required: false,
    description: 'Earliest arrival time (ISO 8601)',
  })
  @ApiQuery({ name: 'arrivalTo', required: false, description: 'Latest arrival time (ISO 8601)' })
  @ApiQuery({ name: 'minPrice', required: false, description: 'Minimum base price', example: 200 })
  @ApiQuery({ name: 'maxPrice', required: false, description: 'Maximum base price', example: 500 })
  @ApiQuery({
    name: 'airline',
    required: false,
    description: 'Airline name (case-insensitive search)',
    example: 'Egypt',
  })
  @ApiOkResponse({
    type: [TripResponseDto],
    description: 'Returns an array of trips matching the search criteria',
    schema: {
      example: [
        {
          id: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
          airlineName: 'Egypt Air',
          flightNumber: 'MS123',
          direction: 'OUTBOUND',
          origin: 'Cairo International Airport (CAI)',
          destination: 'Dubai International Airport (DXB)',
          departureTime: '2025-10-15T08:00:00.000Z',
          arrivalTime: '2025-10-15T12:30:00.000Z',
          basePrice: 299.99,
          infantPrice: 59.99,
          currency: 'USD',
          totalSeats: 180,
          availableSeats: 145,
          returnTripId: null,
          createdAt: '2025-10-01T10:00:00.000Z',
          updatedAt: '2025-10-01T10:00:00.000Z',
        },
      ],
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid query parameters',
    schema: {
      example: {
        statusCode: 400,
        message: 'Departure range end must be after start.',
      },
    },
  })
  async listTrips(@Query() filters: TripSearchQueryDto): Promise<TripResponseDto[]> {
    return this.tripsService.listTrips(filters);
  }

  @Get(':id')
  @Public()
  @ApiOperation({
    summary: 'Get detailed trip information by ID',
    description:
      'Fetches comprehensive trip details including the full seat map, scheduling metadata, pricing, and availability. Use this endpoint before seat selection to display accurate seat options and pricing to users.',
  })
  @ApiOkResponse({
    type: TripResponseDto,
    schema: {
      example: {
        id: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
        airlineName: 'Egypt Air',
        flightNumber: 'MS123',
        direction: 'OUTBOUND',
        origin: 'Cairo International Airport (CAI)',
        destination: 'Dubai International Airport (DXB)',
        departureTime: '2025-10-15T08:00:00.000Z',
        arrivalTime: '2025-10-15T12:30:00.000Z',
        basePrice: 299.99,
  infantPrice: 59.99,
        currency: 'USD',
        totalSeats: 180,
        availableSeats: 145,
        returnTripId: null,
        createdAt: '2025-10-01T10:00:00.000Z',
        updatedAt: '2025-10-01T10:00:00.000Z',
        seats: [
          {
            id: 'c3d4e5f6-a7b8-9012-cdef-123456789012',
            seatNumber: '1A',
            seatClass: 'FIRST',
            position: 'WINDOW',
            isAvailable: true,
            extraLegroom: true,
            priceAdjustment: 500,
            seatPrice: 799.99,
          },
          {
            id: 'd4e5f6a7-b8c9-0123-def1-234567890123',
            seatNumber: '10B',
            seatClass: 'ECONOMY',
            position: 'MIDDLE',
            isAvailable: true,
            extraLegroom: false,
            priceAdjustment: 0,
            seatPrice: 299.99,
          },
        ],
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
  async getTrip(@Param('id', new ParseUUIDPipe()) id: string): Promise<TripResponseDto> {
    return this.tripsService.getTripById(id);
  }

  @Post()
  @ApiBearerAuth()
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Create a new trip (super admin only)',
    description:
      'Publishes a new itinerary into the inventory, including an optional seat map. Provide departure/arrival dates separately from times. Include an optional `returnTrip` schedule to auto-create and link the complementary flight in a single call.',
  })
  @ApiCreatedResponse({ type: TripResponseDto })
  async createTrip(@Body() dto: CreateTripDto): Promise<TripResponseDto> {
    return this.tripsService.createTrip(dto);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Update an existing trip (super admin only)',
    description:
      'Adjusts trip metadata or seat availability. Ideal for last-minute schedule changes or fare adjustments propagated from suppliers.',
  })
  @ApiOkResponse({ type: TripResponseDto })
  async updateTrip(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTripDto,
  ): Promise<TripResponseDto> {
    return this.tripsService.updateTrip(id, dto);
  }
}
