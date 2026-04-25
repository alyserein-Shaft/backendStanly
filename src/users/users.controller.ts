import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  NotFoundException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiBadRequestResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { SanitizedUser, UsersService, DetailedUserInfo } from './users.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UserProfileDto } from './dto/user-profile.dto';
import { CreateAgencyDto } from './dto/create-agency.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { SearchUserByPhoneDto } from './dto/search-user-by-phone.dto';
import { SetSearchPinDto } from './dto/set-search-pin.dto';
import { CreateOfflineUserDto } from './dto/create-offline-user.dto';
import { Throttle } from '@nestjs/throttler';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @Roles(Role.SUPERADMIN)
  @ApiOperation({ summary: 'List all users (superadmin only)' })
  @ApiQuery({
    name: 'role',
    required: false,
    enum: Role,
    description: 'Filter results to a specific user role',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    description: 'Free-text search across name and email (case insensitive)',
    example: 'john',
  })
  @ApiOkResponse({ description: 'List of users', type: UserProfileDto, isArray: true })
  async findAll(@Query() query: ListUsersQueryDto): Promise<UserProfileDto[]> {
    const users = await this.usersService.findAll({ role: query.role, search: query.search });
    return users.map((user) => ({ ...user }));
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update the authenticated user profile' })
  @ApiOkResponse({ description: 'Updated profile', type: UserProfileDto })
  async updateProfile(
    @CurrentUser() user: SanitizedUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<UserProfileDto> {
    return this.usersService.updateProfile(user.id, dto);
  }

  @Post('agencies')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Create an agency account (superadmin only)',
    description:
      'Bootstraps a new agency login with the `AGENCY` role so offline offices can capture bookings on behalf of travelers.',
  })
  @ApiCreatedResponse({ description: 'Agency account created.', type: UserProfileDto })
  async createAgency(@Body() dto: CreateAgencyDto): Promise<UserProfileDto> {
    const agency = await this.usersService.createAgencyAccount(dto);
    return { ...agency };
  }

  @Post('agency/offline-users')
  @Roles(Role.AGENCY)
  @ApiOperation({
    summary: 'Create an offline traveler user (agency only)',
    description:
      'Allows agencies to register offline travelers using minimal information. The traveler email is aliased to the agency email automatically, the phone number is required, and the account is marked as verified.',
  })
  @ApiCreatedResponse({ description: 'Offline user created for the agency.', type: UserProfileDto })
  @ApiBadRequestResponse({ description: 'Validation error or missing phone number.' })
  async createOfflineUser(
    @CurrentUser() agency: SanitizedUser,
    @Body() dto: CreateOfflineUserDto,
  ): Promise<UserProfileDto> {
    return this.usersService.createOfflineUserForAgency(agency, dto);
  }

  @Post('search-by-phone')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } }) // 5 attempts per minute
  @ApiOperation({
    summary: 'Search for user by phone number (flexible search)',
    description:
      'Finds a user by phone number with flexible matching. Supports: (1) Complete numbers with country code (+201234567890), (2) Local format without country code (01234567890), (3) Partial matches anywhere in the phone (1234 finds phones containing "1234"), (4) Prefix search (+20101 finds all phones starting with "+20101"). Rate limited to 5 attempts per minute.',
  })
  @ApiOkResponse({
    description: 'User found successfully',
    schema: {
      example: {
        id: 'uuid',
        email: 'user@example.com',
        name: 'John Smith',
        role: 'USER',
        emailVerified: true,
        phone: '+201234567890',
        createdAt: '2025-01-01T00:00:00.000Z',
        lastLoginAt: '2025-10-11T12:00:00.000Z',
      },
    },
  })
  @ApiNotFoundResponse({ description: 'User not found with this phone number' })
  @ApiBadRequestResponse({ description: 'Invalid phone format' })
  async searchByPhone(@Body() dto: SearchUserByPhoneDto): Promise<DetailedUserInfo> {
    const result = await this.usersService.searchByPhone(dto.phone);
    if (!result) {
      throw new NotFoundException('User not found with this phone number');
    }
    return result;
  }

  @Patch('phone')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Set or update phone number',
    description: 'Allows authenticated users to set or update their phone number.',
  })
  @ApiOkResponse({ description: 'Phone number updated', type: UserProfileDto })
  async setPhone(
    @CurrentUser() user: SanitizedUser,
    @Body() dto: SetSearchPinDto,
  ): Promise<UserProfileDto> {
    return this.usersService.setPhone(user.id, dto.phone);
  }
}
