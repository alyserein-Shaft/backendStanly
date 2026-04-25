import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Length } from 'class-validator';

export class VerifyEmailDto {
  @ApiProperty({ description: 'Verification token sent via email.' })
  @IsString()
  @IsNotEmpty()
  @Length(10, 128)
  token!: string;
}
