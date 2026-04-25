import { ApiProperty } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';

export class ResendVerificationDto {
  @ApiProperty({ description: 'Email address associated with the account.' })
  @IsEmail()
  email!: string;
}
