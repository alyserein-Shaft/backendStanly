import { ApiProperty } from '@nestjs/swagger';
import { UserProfileDto } from '../../users/dto/user-profile.dto';

export class AuthResponseDto {
  @ApiProperty({ description: 'JWT access token' })
  accessToken!: string;

  @ApiProperty({ description: 'Human-readable JWT lifetime applied to the issued token' })
  expiresIn!: string;

  @ApiProperty({
    description: 'Authenticated user information',
    type: () => UserProfileDto,
  })
  user!: UserProfileDto;
}
