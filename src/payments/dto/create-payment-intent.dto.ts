import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsPhoneNumber, IsString, MaxLength } from 'class-validator';

export class CreatePaymentIntentDto {
  @ApiPropertyOptional({ description: 'Customer first name for Paymob billing data.' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  firstName?: string;

  @ApiPropertyOptional({ description: 'Customer last name for Paymob billing data.' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  lastName?: string;

  @ApiPropertyOptional({ description: 'Customer email address for Paymob billing data.' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({
    description: 'Customer phone number for Paymob billing data.',
    example: '+201234567890',
  })
  @IsOptional()
  @IsPhoneNumber(undefined)
  phone?: string;

  @ApiPropertyOptional({
    description: 'Customer city for billing data. Defaults to Cairo.',
    example: 'Cairo',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  city?: string;

  @ApiPropertyOptional({
    description: 'Customer country for billing data. Defaults to EG.',
    example: 'EG',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2)
  country?: string;
}
