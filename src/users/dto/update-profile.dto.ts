import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength, ValidateIf } from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({ description: 'Display name to use for the account', minLength: 3 })
  @IsOptional()
  @IsString()
  @MinLength(3)
  name?: string;

  @ApiPropertyOptional({ description: 'New password to set for the account', minLength: 8 })
  @IsOptional()
  @IsString()
  @MinLength(8)
  newPassword?: string;

  @ApiPropertyOptional({
    description: 'Current password, required when setting a new password',
    minLength: 8,
  })
  @ValidateIf((dto: UpdateProfileDto) => Boolean(dto.newPassword))
  @IsOptional()
  @IsString()
  @MinLength(8)
  currentPassword?: string;
}
