import { ApiProperty } from '@nestjs/swagger';
import { TripDirection } from '@prisma/client';
import { TripSeatResponseDto } from './trip-seat.dto';

export class TripResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  airlineName!: string;

  @ApiProperty({ required: false })
  flightNumber?: string | null;

  @ApiProperty({ enum: TripDirection })
  direction!: TripDirection;

  @ApiProperty()
  origin!: string;

  @ApiProperty()
  destination!: string;

  @ApiProperty()
  departureTime!: Date;

  @ApiProperty()
  arrivalTime!: Date;

  @ApiProperty({ example: 199.99 })
  basePrice!: number;

  @ApiProperty({ example: 49.99 })
  infantPrice!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({ example: 120 })
  totalSeats!: number;

  @ApiProperty({ example: 118 })
  availableSeats!: number;

  @ApiProperty({ type: [TripSeatResponseDto] })
  seatMap!: TripSeatResponseDto[];

  @ApiProperty({ required: false })
  returnTripId?: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
