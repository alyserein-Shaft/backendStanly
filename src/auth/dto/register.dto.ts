import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength, Matches } from 'class-validator';

export class RegisterDto {
  @ApiProperty({
    example: 'John Smith',
    description: 'Full name of the user',
    minLength: 2,
    maxLength: 100,
  })
  @IsString()
  name!: string;

  @ApiProperty({
    example: 'john.smith@example.com',
    description: 'Valid email address (must be unique)',
    format: 'email',
  })
  @IsEmail()
  email!: string;

  @ApiProperty({
    example: 'SecureP@ss123!',
    description:
      'Password must be at least 8 characters and contain uppercase, lowercase, number, and special character',
    minLength: 8,
    format: 'password',
  })
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/, {
    message:
      'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character',
  })
  password!: string;
}
