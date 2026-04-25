import { ApiProperty } from '@nestjs/swagger';
import { Role } from '@prisma/client';

export class UserProfileDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'user@example.com' })
  email!: string;

  @ApiProperty({ example: 'Taylor Doe' })
  name!: string;

  @ApiProperty({ enum: Role, example: Role.USER })
  role!: Role;

  @ApiProperty({ description: 'Indicates whether the user has verified their email address.' })
  emailVerified!: boolean;

  @ApiProperty({ required: false, example: '+201234567890' })
  phone?: string;
}
