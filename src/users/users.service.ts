import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, Role, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { EmailService } from '../notifications/email.service';
import { ConfigService } from '@nestjs/config';

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role?: Role;
  emailVerified?: boolean;
}

export interface CreateAgencyUserInput {
  name: string;
  email: string;
  password: string;
}

export interface CreateOfflineUserInput {
  name: string;
  phone: string;
}

export interface UpdateProfileInput {
  name?: string;
  newPassword?: string;
  currentPassword?: string;
}

export interface SanitizedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  emailVerified: boolean;
  phone?: string;
}

export interface DetailedUserInfo extends SanitizedUser {
  createdAt: Date;
  lastLoginAt: Date | null;
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailVerificationService: EmailVerificationService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {}

  async create(input: CreateUserInput): Promise<User> {
    const normalizedEmail = this.normalizeEmail(input.email);
    try {
      return (await (this.prisma as any).user.create({
        data: {
          name: input.name,
          email: normalizedEmail,
          password: input.password,
          role: input.role ?? Role.USER,
          emailVerifiedAt: input.emailVerified === false ? null : new Date(),
        },
      })) as User;
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('Email already registered.');
      }
      throw error;
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    if (!email) {
      return null;
    }

    return this.prisma.user.findUnique({ where: { email: this.normalizeEmail(email) } });
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async findAll(filter: { role?: Role; search?: string } = {}): Promise<SanitizedUser[]> {
    const where: Prisma.UserWhereInput = {};

    if (filter.role) {
      where.role = filter.role;
    }

    const searchTerm = filter.search?.trim();
    if (searchTerm) {
      where.OR = [
        { name: { contains: searchTerm, mode: 'insensitive' } },
        { email: { contains: searchTerm, mode: 'insensitive' } },
      ];
    }

    const users = await this.prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    return users.map((user) => this.sanitizeUser(user));
  }

  async updateProfile(userId: string, updates: UpdateProfileInput): Promise<SanitizedUser> {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    const data: Prisma.UserUpdateInput = {};

    if (updates.name && updates.name !== existing.name) {
      data.name = updates.name;
    }

    if (updates.newPassword) {
      if (!updates.currentPassword) {
        throw new BadRequestException('Current password is required to set a new password.');
      }

      const isValid = await bcrypt.compare(updates.currentPassword, existing.password);
      if (!isValid) {
        throw new UnauthorizedException('Current password is incorrect.');
      }

      data.password = await bcrypt.hash(updates.newPassword, 12);
    }

    if (Object.keys(data).length === 0) {
      return this.sanitizeUser(existing);
    }

    await this.ensureAgencyEmailImmutability(userId, data);
    const updated = (await (this.prisma as any).user.update({
      where: { id: userId },
      data,
    })) as User;

    return this.sanitizeUser(updated);
  }

  async updateLastLogin(userId: string): Promise<void> {
    try {
  const updatePayload: Prisma.UserUpdateInput = { lastLoginAt: new Date() };
      await this.ensureAgencyEmailImmutability(userId, updatePayload);
      await this.prisma.user.update({
        where: { id: userId },
        data: updatePayload,
      });
    } catch (error) {
      if (!this.isRecordNotFoundError(error)) {
        throw error;
      }
    }
  }

  async updatePassword(userId: string, hashedPassword: string): Promise<void> {
    const data: Prisma.UserUpdateInput = { password: hashedPassword };
    await this.ensureAgencyEmailImmutability(userId, data);
    await (this.prisma as any).user.update({
      where: { id: userId },
      data,
    });
  }

  async markEmailVerified(userId: string): Promise<void> {
    const data: Prisma.UserUpdateInput = { emailVerifiedAt: new Date() };
    await this.ensureAgencyEmailImmutability(userId, data);
    await (this.prisma as any).user.update({
      where: { id: userId },
      data,
    });
  }

  async createAgencyAccount(input: CreateAgencyUserInput): Promise<SanitizedUser> {
    const hashedPassword = await bcrypt.hash(input.password, 12);
    const user = await this.create({
      name: input.name,
      email: input.email,
      password: hashedPassword,
      role: Role.AGENCY,
      emailVerified: true,
    });

    const agencyUser = user.emailVerifiedAt
      ? user
      : ((await (this.prisma as any).user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: new Date() },
        })) as User);

    const { token, expiresAt } = await this.emailVerificationService.issueForUser(user.id);
    const verificationLink = this.buildVerificationLink(token, agencyUser.email);

    try {
      await this.emailService.sendEmailVerificationEmail(
        agencyUser.email,
        verificationLink,
        expiresAt,
      );
    } catch (error) {
      this.logger.error(
        `Failed to dispatch agency verification email to ${agencyUser.email}: ${(error as Error).message}`,
      );
    }

    try {
      await this.emailService.sendAgencyAccountOnboardingEmail({
        to: agencyUser.email,
        agencyName: agencyUser.name,
        temporaryPassword: input.password,
        verificationLink,
        loginUrl: this.buildPortalLoginLink(),
      });
    } catch (error) {
      this.logger.error(
        `Failed to send agency onboarding email to ${agencyUser.email}: ${(error as Error).message}`,
      );
    }

    return this.sanitizeUser(agencyUser);
  }

  private buildVerificationLink(token: string, email: string): string {
    const baseUrl = this.configService.get<string>('EMAIL_VERIFICATION_URL');
    if (!baseUrl) {
      return token;
    }

    try {
      const url = new URL(baseUrl);
      url.searchParams.set('token', token);
      url.searchParams.set('email', email);
      return url.toString();
    } catch {
      return token;
    }
  }

  sanitizeUser(user: User): SanitizedUser {
    const base: any = user as any;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      emailVerified: Boolean(base.emailVerifiedAt ?? base.email_verified_at ?? null),
      phone: base.phone ?? undefined,
    };
  }

  async searchByPhone(phone: string): Promise<DetailedUserInfo | null> {
    const normalizedPhone = phone.trim();

    // Build flexible search query
    // - Exact match: +201012345678 matches +201012345678
    // - Without country code: 01012345678 matches +201012345678
    // - Partial: 1234 matches any phone containing 1234
    // - Prefix: +20101 matches all phones starting with +20101
    const user = await (this.prisma as any).user.findFirst({
      where: {
        phone: {
          contains: normalizedPhone,
        },
      },
    });

    if (!user) {
      this.logger.warn(`No user found for phone: ${normalizedPhone.substring(0, 6)}...`);
      return null;
    }

    const base: any = user;
    this.logger.log(`User found via phone search: ${user.email}`);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      emailVerified: Boolean(base.emailVerifiedAt ?? base.email_verified_at ?? null),
      phone: user.phone ?? undefined,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt ?? null,
    };
  }

  async setPhone(userId: string, phone: string): Promise<SanitizedUser> {
    const user = await this.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const data: Prisma.UserUpdateInput = { phone };
    await this.ensureAgencyEmailImmutability(userId, data);
    const updated = await (this.prisma as any).user.update({
      where: { id: userId },
      data,
    });

    this.logger.log(`User ${user.email} updated phone number`);
    return this.sanitizeUser(updated);
  }

  async createOfflineUserForAgency(
    agency: SanitizedUser,
    input: CreateOfflineUserInput,
  ): Promise<SanitizedUser> {
    const name = input.name.trim();
    const rawPhone = input.phone.replace(/\s+/g, '');

    if (!rawPhone.length) {
      throw new BadRequestException('Phone number is required.');
    }

    const aliasCandidates = this.buildAgencyAliasEmails(agency.email, rawPhone);
    const hashedPassword = await bcrypt.hash(randomBytes(16).toString('hex'), 12);

    for (const aliasEmail of aliasCandidates) {
      try {
        const user = await (this.prisma as any).user.create({
          data: {
            name,
            email: aliasEmail,
            password: hashedPassword,
            role: Role.USER,
            phone: rawPhone,
            emailVerifiedAt: new Date(),
          },
        });
        this.logger.log(`Offline user ${aliasEmail} created for agency ${agency.email}`);
        return this.sanitizeUser(user);
      } catch (error) {
        if (this.isUniqueConstraintError(error)) {
          this.logger.warn(`Email alias collision for ${aliasEmail}, trying fallback`);
          continue;
        }
        throw error;
      }
    }

    throw new ConflictException('Unable to generate a unique email alias for the offline user.');
  }

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private isRecordNotFoundError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
  }

  private buildAgencyAliasEmails(agencyEmail: string, phone: string): string[] {
    const normalizedAgencyEmail = this.normalizeEmail(agencyEmail);
    const atIndex = normalizedAgencyEmail.indexOf('@');
    const local = atIndex === -1 ? normalizedAgencyEmail : normalizedAgencyEmail.slice(0, atIndex);
    const domain = atIndex === -1 ? '' : normalizedAgencyEmail.slice(atIndex + 1);

    const digitsOnly = phone.replace(/\D+/g, '').slice(-12) || randomBytes(4).toString('hex');
    const baseSuffix = `offline-${digitsOnly}`;
    const fallbackSuffix = `${baseSuffix}-${randomBytes(3).toString('hex')}`;

    const buildEmail = (suffix: string) =>
      domain.length ? `${local}+${suffix}@${domain}` : `${local}+${suffix}`;

    return [buildEmail(baseSuffix), buildEmail(fallbackSuffix)];
  }

  private buildPortalLoginLink(): string | null {
    const baseUrl = this.configService.get<string>('BOOKING_PORTAL_BASE_URL');
    if (!baseUrl) {
      return null;
    }

    try {
      const url = new URL(baseUrl);
      url.pathname = `${url.pathname.replace(/\/$/, '')}/login`;
      url.search = '';
      url.hash = '';
      return url.toString();
    } catch (error) {
      this.logger.warn(
        `Failed to build portal login link from ${baseUrl}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async ensureAgencyEmailImmutability(
    userId: string,
    data: Prisma.UserUpdateInput,
  ): Promise<void> {
    if (!Object.prototype.hasOwnProperty.call(data, 'email')) {
      return;
    }

    const emailField = (data as Prisma.UserUpdateInput).email;
    if (emailField === undefined) {
      return;
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });

    if (existing?.role === Role.AGENCY) {
      throw new BadRequestException('Agency email cannot be modified after creation.');
    }
  }
}
