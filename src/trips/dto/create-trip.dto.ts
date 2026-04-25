import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TripDirection } from '@prisma/client';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TripSeatDto } from './trip-seat.dto';

const FLEXIBLE_DATE_REGEX = /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}-\d{1,2}-\d{4})$/;
const TWENTY_FOUR_HOUR_TIME_REGEX = /^([01]?\d|2[0-3]):[0-5]\d$/;

export class ReturnTripScheduleDto {
  @ApiProperty({ example: '10-05-2025', description: 'Date of the return departure (DD-MM-YYYY or YYYY-MM-DD).' })
  @IsString()
  @Matches(FLEXIBLE_DATE_REGEX, {
    message: 'returnTrip.departureDate must match DD-MM-YYYY or YYYY-MM-DD format.',
  })
  departureDate!: string;

  @ApiProperty({ example: '14:30', description: 'Time of the return departure in 24h format (HH:mm).' })
  @IsString()
  @Matches(TWENTY_FOUR_HOUR_TIME_REGEX, {
    message: 'returnTrip.departureTime must match HH:mm 24-hour format.',
  })
  departureTime!: string;

  @ApiProperty({ example: '10-05-2025', description: 'Date of the return arrival (DD-MM-YYYY or YYYY-MM-DD).' })
  @IsString()
  @Matches(FLEXIBLE_DATE_REGEX, {
    message: 'returnTrip.arrivalDate must match DD-MM-YYYY or YYYY-MM-DD format.',
  })
  arrivalDate!: string;

  @ApiProperty({ example: '18:45', description: 'Time of the return arrival in 24h format (HH:mm).' })
  @IsString()
  @Matches(TWENTY_FOUR_HOUR_TIME_REGEX, {
    message: 'returnTrip.arrivalTime must match HH:mm 24-hour format.',
  })
  arrivalTime!: string;
}

export class CreateTripDto {
  @ApiProperty({ example: 'SkyWays' })
  @IsString()
  @IsNotEmpty()
  airlineName!: string;

  @ApiProperty({ example: 'SK123', required: false })
  @IsString()
  @IsOptional()
  @MaxLength(12)
  flightNumber?: string;

  @ApiProperty({ enum: TripDirection })
  @IsEnum(TripDirection)
  direction!: TripDirection;

  @ApiProperty({ example: 'Cairo' })
  @IsString()
  @IsNotEmpty()
  origin!: string;

  @ApiProperty({ example: 'Dubai' })
  @IsString()
  @IsNotEmpty()
  destination!: string;

  @ApiProperty({ example: '10-05-2025', description: 'Departure date using DD-MM-YYYY or YYYY-MM-DD format.' })
  @IsString()
  @Matches(FLEXIBLE_DATE_REGEX, { message: 'departureDate must match DD-MM-YYYY or YYYY-MM-DD format.' })
  departureDate!: string;

  @ApiProperty({ example: '08:00', description: 'Departure time using 24-hour HH:mm format.' })
  @IsString()
  @Matches(TWENTY_FOUR_HOUR_TIME_REGEX, { message: 'departureTime must be a valid HH:mm time.' })
  departureTime!: string;

  @ApiProperty({ example: '10-05-2025', description: 'Arrival date using DD-MM-YYYY or YYYY-MM-DD format.' })
  @IsString()
  @Matches(FLEXIBLE_DATE_REGEX, { message: 'arrivalDate must match DD-MM-YYYY or YYYY-MM-DD format.' })
  arrivalDate!: string;

  @ApiProperty({ example: '12:30', description: 'Arrival time using 24-hour HH:mm format.' })
  @IsString()
  @Matches(TWENTY_FOUR_HOUR_TIME_REGEX, { message: 'arrivalTime must be a valid HH:mm time.' })
  arrivalTime!: string;

  @ApiProperty({ example: 199.99 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  basePrice!: number;

  @ApiPropertyOptional({ example: 49.99, description: 'Discounted fare applied to infant passengers.' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsOptional()
  @Min(0)
  infantPrice?: number;

  @ApiProperty({ example: 'USD', default: 'USD' })
  @IsString()
  @IsOptional()
  @MaxLength(3)
  currency?: string = 'USD';

  @ApiProperty({ example: 120 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  totalSeats!: number;

  @ApiProperty({ type: [TripSeatDto], minItems: 1, required: false })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TripSeatDto)
  seats?: TripSeatDto[];

  @ApiPropertyOptional({
    type: ReturnTripScheduleDto,
    description:
      'Optional shortcut to create and link a matching return trip by supplying the date and time schedule.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReturnTripScheduleDto)
  returnTrip?: ReturnTripScheduleDto;
}
