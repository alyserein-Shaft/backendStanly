import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    example: 'john.smith@example.com',
    description: 'Email address used during registration',
    format: 'email',
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: 'SecureP@ss123!',
    description: 'User password',
    minLength: 8,
    format: 'password',
  })
  @IsString()
  @MinLength(8)
  password!: string;
}
