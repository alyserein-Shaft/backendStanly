import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class SearchUserByPhoneDto {
  @ApiProperty({
    description:
      'Phone number or partial phone to search for. Supports: complete number (+201234567890), local format (01234567890), or partial match (1234)',
    example: '+201234567890',
    examples: {
      complete: {
        summary: 'Complete international format',
        value: '+201234567890',
      },
      local: {
        summary: 'Local format without country code',
        value: '01234567890',
      },
      partial: {
        summary: 'Partial match (4+ digits)',
        value: '1234',
      },
    },
  })
  @IsString()
  @MinLength(4, { message: 'Phone search must be at least 4 characters' })
  phone!: string;
}
