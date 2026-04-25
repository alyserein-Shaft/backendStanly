import { ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { SanitizedUser, UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';
import { Role } from '@prisma/client';
import { PasswordResetService } from './password-reset.service';
import { EmailService } from '../notifications/email.service';
import { EmailVerificationService } from './email-verification.service';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly passwordResetService: PasswordResetService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    private readonly emailVerificationService: EmailVerificationService,
  ) {}

  async register(payload: RegisterDto) {
    const existingUser = await this.usersService.findByEmail(payload.email);
    if (existingUser) {
      throw new ConflictException('Email already registered.');
    }

    const hashedPassword = await bcrypt.hash(payload.password, 10);
    const user = await this.usersService.create({
      ...payload,
      password: hashedPassword,
      role: Role.USER,
      emailVerified: false,
    });

    // Send verification email - don't block registration on email failure
    try {
      const { token, expiresAt } = await this.emailVerificationService.issueForUser(user.id);
      const verificationLink = this.buildVerificationLink(token, user.email);
      await this.emailService.sendEmailVerificationEmail(user.email, verificationLink, expiresAt);
    } catch (error) {
      // Log the error but don't fail the registration
      this.logger.error(
        `Failed to send verification email to ${user.email}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    return this.buildAuthResult(this.usersService.sanitizeUser(user));
  }

  async validateUser(email: string, plainPassword: string) {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      return null;
    }

    const isPasswordValid = await bcrypt.compare(plainPassword, user.password);
    if (!isPasswordValid) {
      return null;
    }

    return this.usersService.sanitizeUser(user);
  }

  async login(user: SanitizedUser) {
    if (!user) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    await this.usersService.updateLastLogin(user.id);

    return this.buildAuthResult(user);
  }

  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      return;
    }

    const { token, expiresAt } = await this.passwordResetService.issueForUser(user.id);
    const resetUrl = this.buildResetLink(token, user.email);

    await this.emailService.sendPasswordResetEmail(user.email, resetUrl, expiresAt);
  }

  async verifyEmail(token: string): Promise<void> {
    const user = await this.emailVerificationService.consume(token);
    const hasVerificationTimestamp = Boolean((user as any).emailVerifiedAt);
    if (!hasVerificationTimestamp) {
      await this.usersService.markEmailVerified(user.id);
    }
  }

  async resendVerification(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    const alreadyVerified = user ? Boolean((user as any).emailVerifiedAt) : false;
    if (!user || alreadyVerified) {
      return;
    }

    try {
      const { token, expiresAt } = await this.emailVerificationService.issueForUser(user.id);
      const verificationLink = this.buildVerificationLink(token, user.email);
      await this.emailService.sendEmailVerificationEmail(user.email, verificationLink, expiresAt);
    } catch (error) {
      this.logger.error(
        `Failed to resend verification email to ${email}`,
        error instanceof Error ? error.stack : String(error),
      );
      // Re-throw for this endpoint since it's explicitly about sending email
      throw error;
    }
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.passwordResetService.consume(token);
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await this.usersService.updatePassword(user.id, hashedPassword);
  }

  private buildAuthResult(user: SanitizedUser) {
    const payload = { sub: user.id, email: user.email, name: user.name, role: user.role };
    const expiresIn = this.getTokenTtl(user.role);
    const accessToken = this.jwtService.sign(payload, { expiresIn });

    return {
      accessToken,
      user,
      expiresIn,
    };
  }

  private getTokenTtl(role: Role): string {
    switch (role) {
      case Role.SUPERADMIN:
        return '6h';
      case Role.AGENCY:
        return '24h';
      case Role.USER:
        return '30d';
      default:
        return this.configService.get<string>('JWT_EXPIRES_IN', '1h');
    }
  }

  private buildResetLink(token: string, email: string): string {
    const baseUrl = this.configService.get<string>('PASSWORD_RESET_URL');
    if (!baseUrl) {
      return token;
    }

    const url = new URL(baseUrl);
    url.searchParams.set('token', token);
    url.searchParams.set('email', email);
    return url.toString();
  }

  private buildVerificationLink(token: string, email: string): string {
    const baseUrl = this.configService.get<string>('EMAIL_VERIFICATION_URL');
    if (!baseUrl) {
      return token;
    }

    const url = new URL(baseUrl);
    url.searchParams.set('token', token);
    url.searchParams.set('email', email);
    return url.toString();
  }
}
