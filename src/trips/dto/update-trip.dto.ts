import { PartialType } from '@nestjs/swagger';
import { CreateTripDto, ReturnTripScheduleDto } from './create-trip.dto';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { TripSeatDto } from './trip-seat.dto';
import { IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateTripDto extends PartialType(CreateTripDto) {
  @ApiPropertyOptional({
    type: [TripSeatDto],
    description: 'Replace the full seat map for the trip.',
  })
  @IsOptional()
  seats?: TripSeatDto[];

  @ApiPropertyOptional({
    type: ReturnTripScheduleDto,
    description:
      'Supply a schedule to create a linked return trip when missing or to update the existing return segment.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReturnTripScheduleDto)
  returnTrip?: ReturnTripScheduleDto;
}
