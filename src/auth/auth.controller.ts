import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiConflictResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { LocalAuthGuard } from './guards/local-auth.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { SkipEmailVerification } from './decorators/skip-email-verification.decorator';
import { SanitizedUser } from '../users/users.service';
import { AuthResponseDto } from './dto/auth-response.dto';
import { UserProfileDto } from '../users/dto/user-profile.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { Role } from '@prisma/client';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Public()
  @ApiOperation({
    summary: 'Register a new user',
    description:
      'Creates a traveler account with email verification. Returns a role-aware access token that can be used immediately to call authenticated endpoints (USER tokens last 30 days by default). An email verification link will be sent to the provided email address.',
  })
  @ApiBody({
    type: RegisterDto,
    examples: {
      standard: {
        value: {
          name: 'John Smith',
          email: 'john.smith@example.com',
          password: 'SecureP@ss123!',
        },
        summary: 'Standard registration',
        description: 'Register a new user with email and password',
      },
    },
  })
  @ApiCreatedResponse({
    description: 'User successfully registered and JWT token issued.',
    type: AuthResponseDto,
    schema: {
      example: {
        accessToken:
          'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhMWIyYzNkNC1lNWY2LTc4OTAtYWJjZC1lZjEyMzQ1Njc4OTAiLCJlbWFpbCI6ImpvaG4uc21pdGhAZXhhbXBsZS5jb20iLCJuYW1lIjoiSm9obiBTbWl0aCIsInJvbGUiOiJVU0VSIiwiaWF0IjoxNzI3ODcyODAwLCJleHAiOjE3Mjc5NTkyMDB9.abc123',
        expiresIn: '30d',
        user: {
          id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
          name: 'John Smith',
          email: 'john.smith@example.com',
          role: 'USER',
          emailVerified: false,
        },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid input data or password requirements not met',
    schema: {
      example: {
        statusCode: 400,
        message: [
          'password must contain at least one uppercase letter, one lowercase letter, one number, and one special character',
        ],
        error: 'Bad Request',
      },
    },
  })
  @ApiConflictResponse({
    description: 'Email address already registered',
    schema: {
      example: {
        statusCode: 409,
        message: 'Unique constraint failed on: email',
        prismaCode: 'P2002',
      },
    },
  })
  async register(@Body() payload: RegisterDto) {
    return this.authService.register(payload);
  }

  @Post('login')
  @Public()
  @UseGuards(LocalAuthGuard)
  @ApiOperation({
    summary: 'Authenticate with email and password',
    description:
      'Validates credentials and issues a role-specific JWT token (SUPERADMIN 6h, AGENCY 24h, USER 30d). Use the returned token in the `Authorization: Bearer <token>` header for subsequent API calls.',
  })
  @ApiBody({
    type: LoginDto,
    examples: {
      standard: {
        value: {
          email: 'john.smith@example.com',
          password: 'SecureP@ss123!',
        },
        summary: 'Standard login',
        description: 'Login with email and password',
      },
    },
  })
  @ApiQuery({
    name: 'role',
    required: true,
    enum: Role,
    description: 'Expected role for the account',
  })
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'User authenticated successfully and JWT token issued.',
    type: AuthResponseDto,
    schema: {
      example: {
        accessToken:
          'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhMWIyYzNkNC1lNWY2LTc4OTAtYWJjZC1lZjEyMzQ1Njc4OTAiLCJlbWFpbCI6ImpvaG4uc21pdGhAZXhhbXBsZS5jb20iLCJuYW1lIjoiSm9obiBTbWl0aCIsInJvbGUiOiJVU0VSIiwiaWF0IjoxNzI3ODcyODAwLCJleHAiOjE3Mjc5NTkyMDB9.xyz789',
        expiresIn: '30d',
        user: {
          id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
          name: 'John Smith',
          email: 'john.smith@example.com',
          role: 'USER',
          emailVerified: true,
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid credentials provided',
    schema: {
      example: {
        statusCode: 401,
        message: 'Unauthorized',
      },
    },
  })
  async login(
    @Body() _payload: LoginDto,
    @CurrentUser() user: SanitizedUser,
    @Query('role') roleQuery: string,
  ) {
    const normalizedRole = roleQuery?.trim().toUpperCase();

    if (!normalizedRole) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isKnownRole = (Object.values(Role) as string[]).includes(normalizedRole);
    if (!isKnownRole || user.role !== normalizedRole) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.authService.login(user);
  }

  @Get('validate-role')
  @Public()
  @ApiOperation({ summary: 'Validate whether a role exists' })
  @ApiQuery({ name: 'role', required: true, description: 'Role to validate', enum: Role })
  @ApiOkResponse({
    description: 'Validation result',
    schema: {
      example: {
        role: 'SUPERADMIN',
        valid: true,
      },
    },
  })
  async validateRole(@Query('role') roleQuery?: string) {
    if (typeof roleQuery !== 'string') {
      return { role: null, valid: false };
    }

    const normalizedRole = roleQuery.trim().toUpperCase();
    const valid = (Object.values(Role) as string[]).includes(normalizedRole);

    return { role: normalizedRole, valid };
  }

  @Get('profile')
  @SkipEmailVerification()
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get the profile of the authenticated user',
    description:
      'Returns the sanitized details for the caller. Useful after login to populate dashboards or verify role assignments.',
  })
  @ApiOkResponse({ description: 'Returns the authenticated user profile.', type: UserProfileDto })
  async profile(@CurrentUser() user: SanitizedUser) {
    return user;
  }

  @Post('forgot-password')
  @Public()
  @ApiOperation({
    summary: 'Send password reset email',
    description:
      'Generates a one-time reset token and emails a link to the user. Always returns 200 to avoid email enumeration.',
  })
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Password reset instructions sent if the account exists.' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.authService.requestPasswordReset(dto.email);
    return {
      message: 'If an account exists for that email, a password reset link has been sent.',
    };
  }

  @Post('reset-password')
  @Public()
  @ApiOperation({
    summary: 'Reset password using the token sent via email',
    description:
      'Consumes a valid reset token, updates the user password, and invalidates active sessions requiring the user to log in again.',
  })
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Password updated successfully.' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto.token, dto.newPassword);
    return { message: 'Password has been reset successfully.' };
  }

  @Post('verify-email')
  @Public()
  @ApiOperation({
    summary: 'Verify email using the token sent after registration',
    description:
      'Marks the user account as verified when provided with a valid, unexpired verification token.',
  })
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Email verified successfully.' })
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    await this.authService.verifyEmail(dto.token);
    return { message: 'Email has been verified successfully.' };
  }

  @Post('resend-verification')
  @Public()
  @ApiOperation({
    summary: 'Resend email verification instructions',
    description:
      'Issues a new verification token for accounts that have not yet confirmed their email address.',
  })
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Verification email resent when applicable.' })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    await this.authService.resendVerification(dto.email);
    return { message: 'If the account is pending verification, a new email has been sent.' };
  }
}
