import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class SetSearchPinDto {
  @ApiProperty({
    description: 'Phone number for the user account',
    example: '+201234567890',
  })
  @IsString()
  @Matches(/^\+?[1-9]\d{1,14}$/, {
    message: 'phone must be a valid phone number in E.164 format',
  })
  phone!: string;
}
