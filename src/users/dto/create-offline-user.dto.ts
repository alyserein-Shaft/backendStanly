import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateOfflineUserDto {
  @ApiProperty({
    description: 'Full name of the traveler or offline user being registered by the agency.',
    example: 'Mahmoud Saleh',
  })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({
    description:
      'Phone number used to identify the offline user. Accepts digits with an optional leading + and must be at least 4 characters.',
    example: '+201001234567',
  })
  @IsString()
  @MinLength(4)
  @MaxLength(20)
  @Matches(/^\+?[0-9]{4,20}$/, {
    message: 'phone must contain only digits and may start with a + prefix',
  })
  phone!: string;
}
