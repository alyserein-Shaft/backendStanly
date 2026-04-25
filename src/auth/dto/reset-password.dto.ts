import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({ description: 'Token received via password reset email.' })
  @IsString()
  token!: string;

  @ApiProperty({ description: 'The new password to set for the account.', minLength: 8 })
  @IsString()
  @MinLength(8)
  newPassword!: string;
}
