import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateAgencyDto {
  @ApiProperty({ description: 'Display name for the agency account.' })
  @IsString()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ description: 'Primary login email for the agency supervisor.' })
  @IsEmail()
  @MaxLength(160)
  email!: string;

  @ApiProperty({
    description: 'Temporary password shared with the agency (will be hashed before storage).',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}
