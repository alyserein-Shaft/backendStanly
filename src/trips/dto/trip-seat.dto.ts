import { ApiProperty } from '@nestjs/swagger';
import { SeatClass, SeatPosition } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString } from 'class-validator';

export class TripSeatDto {
  @ApiProperty({ example: '12A', description: 'Seat identifier within the aircraft.' })
  @IsString()
  seatNumber!: string;

  @ApiProperty({ enum: SeatClass, description: 'Cabin class for the seat.' })
  @IsEnum(SeatClass)
  seatClass!: SeatClass;

  @ApiProperty({ enum: SeatPosition, description: 'Seat position (window, aisle, etc.).' })
  @IsEnum(SeatPosition)
  position!: SeatPosition;

  @ApiProperty({ default: true })
  @IsBoolean()
  @IsOptional()
  isAvailable?: boolean = true;

  @ApiProperty({ default: false })
  @IsBoolean()
  @IsOptional()
  extraLegroom?: boolean = false;

  @ApiProperty({
    example: 25,
    description: 'Additional price applied to the base fare for this seat.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  priceAdjustment?: number = 0;

  @ApiProperty({
    example: 349.99,
    required: false,
    description: 'Absolute price for this seat; overrides base fare when provided.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  seatPrice?: number;
}

export class TripSeatResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  seatNumber!: string;

  @ApiProperty({ enum: SeatClass })
  seatClass!: SeatClass;

  @ApiProperty({ enum: SeatPosition })
  position!: SeatPosition;

  @ApiProperty()
  isAvailable!: boolean;

  @ApiProperty()
  extraLegroom!: boolean;

  @ApiProperty()
  priceAdjustment!: number;

  @ApiProperty({ required: false })
  seatPrice?: number | null;

  @ApiProperty({ description: 'Final fare presented to the customer for this seat.' })
  effectivePrice!: number;
}
