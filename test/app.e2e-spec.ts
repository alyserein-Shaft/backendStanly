import {
  BadRequestException,
  ForbiddenException,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BookingChannel,
  BookingDocumentType,
  BookingStatus,
  BookingStatusTrigger,
  InvoiceStatus,
  PaymentProvider,
  PaymentStatus,
  Role,
  SeatClass,
  SeatPosition,
  TripDirection,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'crypto';
import type { Express } from 'express';
import request from 'supertest';
import { Readable } from 'stream';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordResetService } from '../src/auth/password-reset.service';
import { EmailVerificationService } from '../src/auth/email-verification.service';
import { EmailService } from '../src/notifications/email.service';
import { TripsService } from '../src/trips/trips.service';
import { TripResponseDto } from '../src/trips/dto/trip-response.dto';
import { TripSearchQueryDto } from '../src/trips/dto/trip-search-query.dto';
import { CreateTripDto } from '../src/trips/dto/create-trip.dto';
import { UpdateTripDto } from '../src/trips/dto/update-trip.dto';
import { BookingsService } from '../src/bookings/bookings.service';
import { BookingDocumentsService } from '../src/bookings/booking-documents.service';
import { CreateBookingDto } from '../src/bookings/dto/create-booking.dto';
import {
  BookingResponseDto,
  BookingStatusHistoryResponseDto,
} from '../src/bookings/dto/booking-response.dto';
import {
  AgencyBookingReportDto,
  AgencyBookingReportQueryDto,
  AgencyBookingReportRowDto,
  AgencyBookingReportSummaryDto,
} from '../src/bookings/dto/agency-booking-report.dto';
import { BookingDocumentResponseDto } from '../src/bookings/dto/booking-document-response.dto';
import { UploadBookingDocumentDto } from '../src/bookings/dto/upload-booking-document.dto';
import { UpdateBookingStatusDto } from '../src/bookings/dto/update-booking-status.dto';
import { InvoicesService } from '../src/invoices/invoices.service';
import { GenerateInvoiceDto } from '../src/invoices/dto/generate-invoice.dto';
import { InvoiceResponseDto } from '../src/invoices/dto/invoice-response.dto';
import { PaymentsService } from '../src/payments/payments.service';
import { CreatePaymentIntentDto } from '../src/payments/dto/create-payment-intent.dto';
import { PaymentResponseDto } from '../src/payments/dto/payment-response.dto';
import { PaymobWebhookDto } from '../src/payments/dto/paymob-webhook.dto';
import { UserProfileDto } from '../src/users/dto/user-profile.dto';
import { AnalyticsService } from '../src/analytics/analytics.service';
import { AnalyticsOverviewDto } from '../src/analytics/dto/overview.dto';
import { AnalyticsOperationsSnapshotDto } from '../src/analytics/dto/operations.dto';
import { AnalyticsPerformanceDto } from '../src/analytics/dto/performance.dto';
import { AnalyticsAgencyPerformanceDto } from '../src/analytics/dto/agency-performance.dto';
import { AnalyticsForecastDto } from '../src/analytics/dto/forecast.dto';
import { BookingMaintenanceService } from '../src/bookings/booking-maintenance.service';
import {
  CancellationDeniedException,
  CancellationDenialReason,
} from '../src/common/errors/cancellation-denied.exception';
import {
  CreateUserInput,
  CreateAgencyUserInput,
  CreateOfflineUserInput,
  SanitizedUser,
  UpdateProfileInput,
  UsersService,
} from '../src/users/users.service';

jest.setTimeout(15000);

const API_PREFIX = '/api/v1';
const api = (path: string) => `${API_PREFIX}${path}`;
const formatApiDate = (value: Date) => value.toISOString().slice(0, 10);
const formatApiTime = (value: Date) => value.toISOString().slice(11, 16);

interface MockUser {
  id: string;
  email: string;
  name: string;
  password: string;
  role: Role;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt?: Date;
  emailVerified: boolean;
  phone?: string;
}

class MockPrismaService {
  private bookingsService?: MockBookingsService;

  async enableShutdownHooks() {
    return;
  }

  setBookingsService(service: MockBookingsService) {
    this.bookingsService = service;
  }

  booking = {
    findMany: async (args?: {
      where?: { status?: BookingStatus; createdAt?: { lt?: Date } };
      select?: { id?: boolean };
    }) => {
      if (!this.bookingsService) {
        return [] as Array<{ id: string }>;
      }

      const allBookings = this.bookingsService.listAll();
      const where = args?.where;
      const select = args?.select;

      const filtered = allBookings.filter((booking) => {
        const statusMatch = !where?.status || booking.status === where.status;
        const createdAtLt = where?.createdAt?.lt;
        const createdAtMatch = !createdAtLt || booking.createdAt < createdAtLt;
        return statusMatch && createdAtMatch;
      });

      if (select?.id) {
        return filtered.map((booking) => ({ id: booking.id }));
      }

      return filtered;
    },
  };
}

class MockUsersService {
  private readonly users = new Map<string, MockUser>();
  private emailService?: MockEmailService;
  private emailVerificationService?: MockEmailVerificationService;

  setEmailService(emailService: MockEmailService) {
    this.emailService = emailService;
  }

  setEmailVerificationService(service: MockEmailVerificationService) {
    this.emailVerificationService = service;
  }

  async create(input: CreateUserInput): Promise<MockUser> {
    const existing = await this.findByEmail(input.email);
    if (existing) {
      throw new Error('Duplicate email');
    }

    const now = new Date();
    const user: MockUser = {
      id: randomUUID(),
      email: input.email,
      name: input.name,
      password: input.password,
      role: input.role ?? Role.USER,
      createdAt: now,
      updatedAt: now,
      emailVerified: input.emailVerified ?? true,
    };
    this.users.set(user.id, user);
    return user;
  }

  async createAgencyAccount(input: CreateAgencyUserInput): Promise<SanitizedUser> {
    const hashedPassword = await bcrypt.hash(input.password, 12);
    const created = await this.create({
      email: input.email,
      name: input.name,
      password: hashedPassword,
      role: Role.AGENCY,
      emailVerified: false,
    });

    let verificationLink = 'token';
    let expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

    if (this.emailVerificationService) {
      const issued = await this.emailVerificationService.issueForUser(created.id);
      verificationLink = this.buildVerificationLink(issued.token, created.email);
      expiresAt = issued.expiresAt;
    }

    if (this.emailService) {
      await this.emailService.sendEmailVerificationEmail(created.email, verificationLink, expiresAt);
      await this.emailService.sendAgencyAccountOnboardingEmail({
        to: created.email,
        agencyName: created.name,
        temporaryPassword: input.password,
        verificationLink,
        loginUrl: this.buildLoginLink(),
      });
    }

    created.emailVerified = true;
    return this.sanitizeUser(created);
  }

  async createOfflineUserForAgency(
    agency: SanitizedUser,
    input: CreateOfflineUserInput,
  ): Promise<SanitizedUser> {
    const aliasEmail = this.generateAgencyAliasEmail(agency.email, input.phone);

    if (await this.findByEmail(aliasEmail)) {
      throw new Error('Duplicate email');
    }

    const now = new Date();
    const user: MockUser = {
      id: randomUUID(),
      email: aliasEmail,
      name: input.name,
      password: await bcrypt.hash(randomBytes(12).toString('hex'), 12),
      role: Role.USER,
      createdAt: now,
      updatedAt: now,
      emailVerified: true,
      phone: input.phone,
    };

    this.users.set(user.id, user);
    return this.sanitizeUser(user);
  }

  async findByEmail(email: string): Promise<MockUser | null> {
    for (const user of this.users.values()) {
      if (user.email === email) {
        return user;
      }
    }
    return null;
  }

  async findById(id: string): Promise<MockUser | null> {
    return this.users.get(id) ?? null;
  }

  async findAll(filter: { role?: Role; search?: string } = {}): Promise<SanitizedUser[]> {
    let results = [...this.users.values()];

    if (filter.role) {
      results = results.filter((user) => user.role === filter.role);
    }

    const term = filter.search?.trim().toLowerCase();
    if (term) {
      results = results.filter((user) => {
        const haystack = `${user.name ?? ''} ${user.email}`.toLowerCase();
        return haystack.includes(term);
      });
    }

    results.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return results.map((user) => this.sanitizeUser(user));
  }

  async updateProfile(userId: string, updates: UpdateProfileInput): Promise<SanitizedUser> {
    const existing = await this.findById(userId);
    if (!existing) {
      throw new Error('User not found');
    }

    if (updates.name && updates.name !== existing.name) {
      existing.name = updates.name;
    }

    if (updates.newPassword) {
      if (!updates.currentPassword) {
        throw new Error('Current password required');
      }

      const isValid = await bcrypt.compare(updates.currentPassword, existing.password);
      if (!isValid) {
        throw new Error('Current password invalid');
      }

      existing.password = await bcrypt.hash(updates.newPassword, 12);
    }

    existing.updatedAt = new Date();
    return this.sanitizeUser(existing);
  }

  async updatePassword(userId: string, hashedPassword: string): Promise<void> {
    const user = await this.findById(userId);
    if (!user) {
      throw new Error('User not found');
    }

    user.password = hashedPassword;
    user.updatedAt = new Date();
  }

  async updateLastLogin(userId: string): Promise<void> {
    const user = await this.findById(userId);
    if (user) {
      user.lastLoginAt = new Date();
    }
  }

  async markEmailVerified(userId: string): Promise<void> {
    const user = await this.findById(userId);
    if (user) {
      user.emailVerified = true;
    }
  }

  sanitizeUser(user: MockUser): SanitizedUser {
    const { id, email, name, role, emailVerified, phone } = user;
    return { id, email, name, role, emailVerified, phone };
  }

  async searchByPhone(phone: string) {
    const searchTerm = phone.trim();

    for (const user of this.users.values()) {
      if (user.phone && user.phone.includes(searchTerm)) {
        return {
          ...this.sanitizeUser(user),
          createdAt: user.createdAt,
          lastLoginAt: user.lastLoginAt ?? null,
        };
      }
    }
    return null;
  }

  async setPhone(userId: string, phone: string): Promise<SanitizedUser> {
    const user = await this.findById(userId);
    if (!user) {
      throw new Error('User not found');
    }

    user.phone = phone;
    user.updatedAt = new Date();
    return this.sanitizeUser(user);
  }

  private generateAgencyAliasEmail(agencyEmail: string, phone: string): string {
    const normalized = agencyEmail.toLowerCase();
    const atIndex = normalized.indexOf('@');
    const local = atIndex === -1 ? normalized : normalized.slice(0, atIndex);
    const domain = atIndex === -1 ? '' : normalized.slice(atIndex + 1);
    const phoneDigits = phone.replace(/\D+/g, '').slice(-12) || randomBytes(4).toString('hex');

    const primaryAlias = this.composeAlias(local, domain, `offline-${phoneDigits}`);
    if (!this.isEmailTaken(primaryAlias)) {
      return primaryAlias;
    }

    const fallbackAlias = this.composeAlias(
      local,
      domain,
      `offline-${phoneDigits}-${randomBytes(3).toString('hex')}`,
    );
    if (!this.isEmailTaken(fallbackAlias)) {
      return fallbackAlias;
    }

    return this.composeAlias(local, domain, `offline-${randomBytes(6).toString('hex')}`);
  }

  private composeAlias(local: string, domain: string, suffix: string): string {
    return domain.length ? `${local}+${suffix}@${domain}` : `${local}+${suffix}`;
  }

  private isEmailTaken(email: string): boolean {
    for (const user of this.users.values()) {
      if (user.email === email) {
        return true;
      }
    }
    return false;
  }

  private buildVerificationLink(token: string, email: string): string {
    const baseUrl = process.env.EMAIL_VERIFICATION_URL;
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

  private buildLoginLink(): string | null {
    const baseUrl = process.env.BOOKING_PORTAL_BASE_URL;
    if (!baseUrl) {
      return null;
    }

    try {
      const url = new URL(baseUrl);
      url.pathname = `${url.pathname.replace(/\/$/, '')}/login`;
      url.search = '';
      url.hash = '';
      return url.toString();
    } catch {
      return null;
    }
  }
}

class MockPasswordResetService {
  private readonly tokens = new Map<string, { userId: string; expiresAt: Date }>();

  constructor(private readonly usersService: MockUsersService) {}

  async issueForUser(userId: string): Promise<{ token: string; expiresAt: Date }> {
    for (const [token, entry] of [...this.tokens.entries()]) {
      if (entry.userId === userId) {
        this.tokens.delete(token);
      }
    }

    const token = randomUUID();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    this.tokens.set(token, { userId, expiresAt });

    return { token, expiresAt };
  }

  async consume(token: string): Promise<MockUser> {
    const entry = this.tokens.get(token);
    if (!entry || entry.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Reset token is invalid or has expired.');
    }

    this.tokens.delete(token);
    const user = await this.usersService.findById(entry.userId);
    if (!user) {
      throw new UnauthorizedException('User referenced by reset token no longer exists.');
    }

    return user;
  }
}

class MockEmailVerificationService {
  private readonly tokens = new Map<string, { userId: string; expiresAt: Date }>();

  constructor(private readonly usersService: MockUsersService) {}

  async issueForUser(userId: string): Promise<{ token: string; expiresAt: Date }> {
    for (const [token, entry] of [...this.tokens.entries()]) {
      if (entry.userId === userId) {
        this.tokens.delete(token);
      }
    }

    const token = randomUUID();
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    this.tokens.set(token, { userId, expiresAt });
    return { token, expiresAt };
  }

  async consume(token: string): Promise<MockUser> {
    const entry = this.tokens.get(token);
    if (!entry || entry.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Verification token is invalid or has expired.');
    }

    this.tokens.delete(token);
    const user = await this.usersService.findById(entry.userId);
    if (!user) {
      throw new UnauthorizedException('User referenced by verification token no longer exists.');
    }

    return user;
  }

  reset() {
    this.tokens.clear();
  }
}

class MockEmailService {
  public readonly sent: Array<{ to: string; link: string; expiresAt: Date }> = [];
  public readonly verifications: Array<{ to: string; link: string; expiresAt: Date }> = [];
  public readonly statusUpdates: Array<{
    to: string;
    referenceCode: string;
    status: BookingStatus;
    note?: string | null;
  }> = [];
  public readonly paymentConfirmations: Array<{
    to: string;
    referenceCode: string;
    totalAmount: number;
    currency: string;
    seatCount: number;
    airlineName: string;
    origin: string;
    destination: string;
    departureTime: Date;
    arrivalTime: Date;
    bookingLink: string | null;
  }> = [];
  public readonly agencyAlerts: Array<{
    agencyName?: string | null;
    agencyEmail?: string | null;
    bookingReference: string;
    travelerName?: string | null;
    travelerEmail?: string | null;
    travelerPhone?: string | null;
    trip: {
      airlineName: string;
      origin: string;
      destination: string;
      departureTime: Date;
      arrivalTime: Date;
    };
  }> = [];
  public readonly agencyOnboarding: Array<{
    to: string;
    agencyName: string;
    temporaryPassword: string;
    verificationLink: string;
    loginUrl: string | null;
  }> = [];

  async sendPasswordResetEmail(to: string, resetLink: string, expiresAt: Date): Promise<void> {
    this.sent.push({ to, link: resetLink, expiresAt });
  }

  async sendEmailVerificationEmail(
    to: string,
    verificationLink: string,
    expiresAt: Date,
  ): Promise<void> {
    this.verifications.push({ to, link: verificationLink, expiresAt });
  }

  async sendBookingStatusUpdateEmail(
    to: string,
    referenceCode: string,
    status: BookingStatus,
    note?: string | null,
  ): Promise<void> {
    this.statusUpdates.push({ to, referenceCode, status, note: note ?? null });
  }

  async sendBookingPaymentConfirmationEmail(details: {
    to: string;
    referenceCode: string;
    totalAmount: number;
    currency: string;
    seatCount: number;
    airlineName: string;
    origin: string;
    destination: string;
    departureTime: Date;
    arrivalTime: Date;
  }): Promise<void> {
    this.paymentConfirmations.push({
      ...details,
      bookingLink: null,
    });
  }

  async sendAgencyBookingCapturedEmail(details: {
    agencyName?: string | null;
    agencyEmail?: string | null;
    bookingReference: string;
    travelerName?: string | null;
    travelerEmail?: string | null;
    travelerPhone?: string | null;
    trip: {
      airlineName: string;
      origin: string;
      destination: string;
      departureTime: Date;
      arrivalTime: Date;
    };
  }): Promise<void> {
    this.agencyAlerts.push(details);
  }

  async sendAgencyAccountOnboardingEmail(details: {
    to: string;
    agencyName: string;
    temporaryPassword: string;
    verificationLink: string;
    loginUrl?: string | null;
  }): Promise<void> {
    this.agencyOnboarding.push({
      ...details,
      loginUrl: details.loginUrl ?? null,
    });
  }
}

type MockTripSeat = TripResponseDto['seatMap'][number];

class MockTripsService {
  private readonly trips: TripResponseDto[] = [];

  private cloneSeatMapForReturn(seatMap: MockTripSeat[]): MockTripSeat[] {
    return seatMap.map((seat) => ({
      ...seat,
      id: randomUUID(),
    }));
  }

  private getOppositeDirection(direction: TripDirection): TripDirection {
    return direction === TripDirection.OUTBOUND ? TripDirection.RETURN : TripDirection.OUTBOUND;
  }

  private combineDateAndTime(dateValue: string, timeValue: string): Date {
    const { year, month, day } = this.parseDateParts(dateValue);
    const [hoursStr, minutesStr] = timeValue.split(':');
    const hours = Number.parseInt(hoursStr ?? '', 10);
    const minutes = Number.parseInt(minutesStr ?? '', 10);

    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
      throw new BadRequestException('Invalid time format supplied.');
    }

    return new Date(Date.UTC(year, month - 1, day, hours, minutes));
  }

  private parseDateParts(value: string) {
    const parts = value.split('-').map((segment) => Number.parseInt(segment, 10));

    if (parts.length !== 3 || parts.some((part) => Number.isNaN(part))) {
      throw new BadRequestException('Invalid date format supplied.');
    }

    let year: number;
    let month: number;
    let day: number;

    if (parts[0] > 31) {
      [year, month, day] = parts;
    } else if (parts[2] > 31) {
      [day, month, year] = parts;
    } else {
      throw new BadRequestException('Date must follow DD-MM-YYYY or YYYY-MM-DD format.');
    }

    if (month < 1 || month > 12) {
      throw new BadRequestException('Month must be between 1 and 12.');
    }

    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day < 1 || day > maxDay) {
      throw new BadRequestException(`Day must be between 1 and ${maxDay}.`);
    }

    return { year, month, day };
  }

  private formatDate(date: Date): string {
    const year = date.getUTCFullYear();
    const month = (date.getUTCMonth() + 1).toString().padStart(2, '0');
    const day = date.getUTCDate().toString().padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private formatTime(date: Date): string {
    const hours = date.getUTCHours().toString().padStart(2, '0');
    const minutes = date.getUTCMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  async createTrip(dto: CreateTripDto): Promise<TripResponseDto> {
    const createdAt = new Date();
    const departureTime = this.combineDateAndTime(dto.departureDate, dto.departureTime);
    const arrivalTime = this.combineDateAndTime(dto.arrivalDate, dto.arrivalTime);
    const infantPrice = dto.infantPrice ?? 0;

    const seatMap: MockTripSeat[] = (dto.seats ?? []).map((seat) => ({
      id: randomUUID(),
      seatNumber: seat.seatNumber,
      seatClass: seat.seatClass,
      position: seat.position,
      isAvailable: seat.isAvailable ?? true,
      extraLegroom: seat.extraLegroom ?? false,
      priceAdjustment: seat.priceAdjustment ?? 0,
      seatPrice: seat.seatPrice ?? null,
      effectivePrice: seat.seatPrice ?? dto.basePrice + (seat.priceAdjustment ?? 0),
    }));

    const availableSeats = seatMap.length
      ? seatMap.filter((seat) => seat.isAvailable).length
      : dto.totalSeats;

    const tripId = randomUUID();
    const trip: TripResponseDto = {
      id: tripId,
      airlineName: dto.airlineName,
      flightNumber: dto.flightNumber ?? null,
      direction: dto.direction,
      origin: dto.origin,
      destination: dto.destination,
      departureTime,
      arrivalTime,
      basePrice: dto.basePrice,
      infantPrice,
      currency: dto.currency ?? 'USD',
      totalSeats: dto.totalSeats,
      availableSeats,
      seatMap,
      returnTripId: null,
      createdAt,
      updatedAt: createdAt,
    };

    this.trips.push(trip);

    if (dto.returnTrip) {
      const returnDeparture = this.combineDateAndTime(
        dto.returnTrip.departureDate,
        dto.returnTrip.departureTime,
      );
      const returnArrival = this.combineDateAndTime(
        dto.returnTrip.arrivalDate,
        dto.returnTrip.arrivalTime,
      );

      const returnTripId = randomUUID();
      const returnTrip: TripResponseDto = {
        id: returnTripId,
        airlineName: dto.airlineName,
        flightNumber: dto.flightNumber ?? null,
        direction: this.getOppositeDirection(dto.direction),
        origin: dto.destination,
        destination: dto.origin,
        departureTime: returnDeparture,
        arrivalTime: returnArrival,
        basePrice: dto.basePrice,
        infantPrice,
        currency: dto.currency ?? 'USD',
        totalSeats: dto.totalSeats,
        availableSeats,
        seatMap: this.cloneSeatMapForReturn(seatMap),
        returnTripId: tripId,
        createdAt,
        updatedAt: createdAt,
      };

      trip.returnTripId = returnTripId;
      this.trips.push(returnTrip);
    }
    return trip;
  }

  async updateTrip(id: string, dto: UpdateTripDto): Promise<TripResponseDto> {
    const index = this.trips.findIndex((item) => item.id === id);
    if (index === -1) {
      throw new NotFoundException('Trip not found');
    }

    const existing = this.trips[index];

    const shouldUpdateDeparture =
      dto.departureDate !== undefined || dto.departureTime !== undefined;
    const shouldUpdateArrival = dto.arrivalDate !== undefined || dto.arrivalTime !== undefined;

    const departureTime = shouldUpdateDeparture
      ? this.combineDateAndTime(
          dto.departureDate ?? this.formatDate(existing.departureTime),
          dto.departureTime ?? this.formatTime(existing.departureTime),
        )
      : existing.departureTime;

    const arrivalTime = shouldUpdateArrival
      ? this.combineDateAndTime(
          dto.arrivalDate ?? this.formatDate(existing.arrivalTime),
          dto.arrivalTime ?? this.formatTime(existing.arrivalTime),
        )
      : existing.arrivalTime;

    if (Number.isNaN(departureTime.getTime()) || Number.isNaN(arrivalTime.getTime())) {
      throw new BadRequestException('Invalid departure or arrival timestamp.');
    }

    if (arrivalTime <= departureTime) {
      throw new BadRequestException('Arrival time must be after departure time.');
    }

    const origin = dto.origin ?? existing.origin;
    const destination = dto.destination ?? existing.destination;

    if (origin.trim().toLowerCase() === destination.trim().toLowerCase()) {
      throw new BadRequestException('Origin and destination must differ.');
    }

    const totalSeats = dto.totalSeats ?? existing.totalSeats;
    let seatMap = existing.seatMap.map((seat) => ({ ...seat }));
    let availableSeats = existing.availableSeats;

    if (dto.seats) {
      if (dto.seats.length && dto.seats.length !== totalSeats) {
        throw new BadRequestException('Seat map length must match totalSeats when provided.');
      }

      seatMap = dto.seats.map((seat) => ({
        id: randomUUID(),
        seatNumber: seat.seatNumber,
        seatClass: seat.seatClass,
        position: seat.position,
        isAvailable: seat.isAvailable ?? true,
        extraLegroom: seat.extraLegroom ?? false,
        priceAdjustment: seat.priceAdjustment ?? 0,
        seatPrice: seat.seatPrice ?? null,
        effectivePrice:
          seat.seatPrice ?? (dto.basePrice ?? existing.basePrice) + (seat.priceAdjustment ?? 0),
      }));

      availableSeats = seatMap.length
        ? seatMap.filter((seat) => seat.isAvailable).length
        : totalSeats;

      if (availableSeats > totalSeats) {
        throw new BadRequestException('availableSeats cannot exceed totalSeats.');
      }
    } else if (dto.totalSeats !== undefined) {
      availableSeats = Math.min(availableSeats, totalSeats);
    }

    const updatedBasePrice = dto.basePrice ?? existing.basePrice;
    const updatedInfantPrice = dto.infantPrice ?? existing.infantPrice;

    const updated: TripResponseDto = {
      ...existing,
      airlineName: dto.airlineName ?? existing.airlineName,
      flightNumber: dto.flightNumber ?? existing.flightNumber,
      direction: dto.direction ?? existing.direction,
      origin,
      destination,
      departureTime,
      arrivalTime,
      basePrice: updatedBasePrice,
  infantPrice: updatedInfantPrice,
      currency: dto.currency ?? existing.currency,
      totalSeats,
      availableSeats,
      seatMap,
      returnTripId: existing.returnTripId ?? null,
      updatedAt: new Date(),
    };

    let linkedReturnTrip: TripResponseDto | undefined;
    if (updated.returnTripId) {
      linkedReturnTrip = this.trips.find((trip) => trip.id === updated.returnTripId);
    }

    if (dto.returnTrip) {
      const returnDeparture = this.combineDateAndTime(
        dto.returnTrip.departureDate,
        dto.returnTrip.departureTime,
      );
      const returnArrival = this.combineDateAndTime(
        dto.returnTrip.arrivalDate,
        dto.returnTrip.arrivalTime,
      );

      if (!linkedReturnTrip) {
        linkedReturnTrip = {
          id: randomUUID(),
          airlineName: updated.airlineName,
          flightNumber: updated.flightNumber ?? null,
          direction: this.getOppositeDirection(updated.direction),
          origin: destination,
          destination: origin,
          departureTime: returnDeparture,
          arrivalTime: returnArrival,
          basePrice: updatedBasePrice,
          infantPrice: updatedInfantPrice,
          currency: updated.currency,
          totalSeats,
          availableSeats,
          seatMap: this.cloneSeatMapForReturn(updated.seatMap),
          returnTripId: updated.id,
          createdAt: new Date(),
          updatedAt: updated.updatedAt,
        };
        this.trips.push(linkedReturnTrip);
      } else {
        linkedReturnTrip.airlineName = updated.airlineName;
        linkedReturnTrip.flightNumber = updated.flightNumber ?? null;
        linkedReturnTrip.direction = this.getOppositeDirection(updated.direction);
        linkedReturnTrip.origin = destination;
        linkedReturnTrip.destination = origin;
        linkedReturnTrip.departureTime = returnDeparture;
        linkedReturnTrip.arrivalTime = returnArrival;
        linkedReturnTrip.basePrice = updatedBasePrice;
        linkedReturnTrip.infantPrice = updatedInfantPrice;
        linkedReturnTrip.currency = updated.currency;
        linkedReturnTrip.totalSeats = totalSeats;
        linkedReturnTrip.availableSeats = availableSeats;
        linkedReturnTrip.seatMap = this.cloneSeatMapForReturn(updated.seatMap);
        linkedReturnTrip.returnTripId = updated.id;
        linkedReturnTrip.updatedAt = updated.updatedAt;
      }

      updated.returnTripId = linkedReturnTrip.id;
      linkedReturnTrip.returnTripId = updated.id;
    }

    if (updated.returnTripId === id) {
      throw new BadRequestException('Trip cannot reference itself as a return trip.');
    }

    this.trips[index] = updated;
    return updated;
  }

  async listTrips(
    filters: TripSearchQueryDto = new TripSearchQueryDto(),
  ): Promise<TripResponseDto[]> {
    const toComparable = (value?: string) => value?.toLowerCase().trim() ?? undefined;
    const fromFilter = toComparable(filters.from);
    const toFilter = toComparable(filters.to);
    const airlineFilter = toComparable(filters.airline);

    const toTimestamp = (value?: string) => {
      if (!value) {
        return undefined;
      }
      const parsed = new Date(value).getTime();
      if (Number.isNaN(parsed)) {
        throw new BadRequestException('Invalid date filter provided.');
      }
      return parsed;
    };

    const departureFrom = toTimestamp(filters.departureFrom);
    const departureTo = toTimestamp(filters.departureTo);
    const arrivalFrom = toTimestamp(filters.arrivalFrom);
    const arrivalTo = toTimestamp(filters.arrivalTo);

    if (departureFrom !== undefined && departureTo !== undefined && departureTo < departureFrom) {
      throw new BadRequestException('Departure range end must be after start.');
    }

    if (arrivalFrom !== undefined && arrivalTo !== undefined && arrivalTo < arrivalFrom) {
      throw new BadRequestException('Arrival range end must be after start.');
    }

    if (
      filters.minPrice !== undefined &&
      filters.maxPrice !== undefined &&
      filters.minPrice > filters.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice.');
    }

    const filtered = this.trips.filter((trip) => {
      if (fromFilter && !trip.origin.toLowerCase().includes(fromFilter)) {
        return false;
      }

      if (toFilter && !trip.destination.toLowerCase().includes(toFilter)) {
        return false;
      }

      if (airlineFilter && !trip.airlineName.toLowerCase().includes(airlineFilter)) {
        return false;
      }

      if (filters.direction && trip.direction !== filters.direction) {
        return false;
      }

      const departureTime = trip.departureTime.getTime();
      if (departureFrom !== undefined && departureTime < departureFrom) {
        return false;
      }
      if (departureTo !== undefined && departureTime > departureTo) {
        return false;
      }

      const arrivalTime = trip.arrivalTime.getTime();
      if (arrivalFrom !== undefined && arrivalTime < arrivalFrom) {
        return false;
      }
      if (arrivalTo !== undefined && arrivalTime > arrivalTo) {
        return false;
      }

      if (filters.minPrice !== undefined && trip.basePrice < filters.minPrice) {
        return false;
      }

      if (filters.maxPrice !== undefined && trip.basePrice > filters.maxPrice) {
        return false;
      }

      if (
        filters.minAvailableSeats !== undefined &&
        trip.availableSeats < filters.minAvailableSeats
      ) {
        return false;
      }

      return true;
    });

    const sorted = [...filtered].sort(
      (a, b) => a.departureTime.getTime() - b.departureTime.getTime(),
    );

    const start = filters.offset ?? 0;
    const limited =
      filters.limit !== undefined
        ? sorted.slice(start, start + filters.limit)
        : sorted.slice(start);

    return limited.map((trip) => ({
      ...trip,
      seatMap: trip.seatMap.map((seat) => ({ ...seat })),
    }));
  }

  async getTripById(id: string): Promise<TripResponseDto> {
    const trip = this.trips.find((item) => item.id === id);
    if (!trip) {
      throw new NotFoundException('Trip not found');
    }
    return trip;
  }

  reset() {
    this.trips.length = 0;
  }
}

const MOCK_ADMIN_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  [BookingStatus.PENDING_PAYMENT]: [BookingStatus.CANCELLED, BookingStatus.ADMIN_REVIEW],
  [BookingStatus.PAYMENT_SUBMITTED]: [
    BookingStatus.ADMIN_REVIEW,
    BookingStatus.CONFIRMED,
    BookingStatus.REJECTED,
  ],
  [BookingStatus.ADMIN_REVIEW]: [
    BookingStatus.CONFIRMED,
    BookingStatus.REJECTED,
    BookingStatus.CANCELLED,
  ],
  [BookingStatus.CONFIRMED]: [BookingStatus.CANCELLED],
  [BookingStatus.REJECTED]: [],
  [BookingStatus.CANCELLED]: [],
};

const RELEASE_STATUS_SET = new Set<BookingStatus>([
  BookingStatus.CANCELLED,
  BookingStatus.REJECTED,
]);

class MockBookingsService {
  private readonly bookings = new Map<string, BookingResponseDto>();

  constructor(
    private readonly tripsService: MockTripsService,
    private readonly emailService?: MockEmailService,
  ) {}

  async create(user: SanitizedUser, dto: CreateBookingDto): Promise<BookingResponseDto> {
    const uniqueSeatIds = [...new Set(dto.seatIds)];

    if (uniqueSeatIds.length !== dto.seatIds.length) {
      throw new BadRequestException('Duplicate seats provided.');
    }

    const trip = await this.tripsService.getTripById(dto.tripId);

    if (trip.availableSeats < uniqueSeatIds.length) {
      throw new BadRequestException('Not enough seats remaining.');
    }

    const seats = trip.seatMap.filter((seat) => uniqueSeatIds.includes(seat.id));

    if (seats.length !== uniqueSeatIds.length) {
      throw new BadRequestException('One or more seats are invalid for this trip.');
    }

    if (seats.some((seat) => !seat.isAvailable)) {
      throw new BadRequestException('One or more selected seats are no longer available.');
    }

    const isAgency = user.role === Role.AGENCY;
    const isSupervisor = user.role === Role.SUPERADMIN;
    const isOfflineActor = isAgency || isSupervisor;

    if (isOfflineActor) {
      const trimmedName = dto.travelerName?.trim();
      if (!trimmedName) {
        throw new BadRequestException('Traveler name is required for agency-assisted bookings.');
      }

      const hasContact = Boolean(dto.travelerEmail) || Boolean(dto.travelerPhone);
      if (!hasContact) {
        throw new BadRequestException('Provide an email or phone number for the traveler contact.');
      }
    }

    const bookingId = randomUUID();
    const now = new Date();
    const bookingSeats = seats.map((seat) => ({
      id: randomUUID(),
      tripSeatId: seat.id,
      seatNumber: seat.seatNumber,
      seatClass: seat.seatClass,
      position: seat.position,
      seatPrice: seat.seatPrice ?? null,
      effectivePrice: seat.effectivePrice,
    }));

    seats.forEach((seat) => {
      seat.isAvailable = false;
    });
    trip.availableSeats = Math.max(0, trip.availableSeats - bookingSeats.length);

    const totalAmount = bookingSeats.reduce((sum, seat) => sum + seat.effectivePrice, 0);

    const normalize = (value?: string | null): string | null => {
      if (!value) {
        return null;
      }
      const trimmed = value.trim();
      return trimmed.length ? trimmed : null;
    };

    const initialStatus = isOfflineActor ? BookingStatus.ADMIN_REVIEW : BookingStatus.PENDING_PAYMENT;
    const initialTrigger = isOfflineActor ? BookingStatusTrigger.SYSTEM : BookingStatusTrigger.USER;
    const initialNote = isOfflineActor
      ? 'Offline booking captured; awaiting supervisor confirmation.'
      : 'Booking created and awaiting payment.';

    const initialHistory = this.buildHistoryEntry({
      bookingId,
      previousStatus: null,
      newStatus: initialStatus,
      trigger: initialTrigger,
      actor: user,
      note: initialNote,
      createdAt: now,
    });

    const booking: BookingResponseDto = {
      id: bookingId,
      referenceCode: `BK-${bookingId.slice(0, 8).toUpperCase()}`,
      status: initialStatus,
      totalAmount: Number(totalAmount.toFixed(2)),
      currency: trip.currency,
      seatCount: bookingSeats.length,
      infantCount: 0,
      infantTotalAmount: 0,
      userId: user.id,
      channel: isOfflineActor ? BookingChannel.AGENCY_PORTAL : BookingChannel.TRAVELER_PORTAL,
      travelerName: isOfflineActor ? normalize(dto.travelerName) : null,
      travelerEmail: isOfflineActor ? normalize(dto.travelerEmail) : null,
      travelerPhone: isOfflineActor ? normalize(dto.travelerPhone) : null,
      offlineReference: isOfflineActor ? normalize(dto.offlineReference) : null,
      agencyNotes: isOfflineActor ? normalize(dto.agencyNotes) : null,
      offline:
        isOfflineActor && dto.offline
          ? {
              paidAmount: dto.offline.paidAmount,
              remainingAmount: dto.offline.remainingAmount,
              paymentMethod: dto.offline.paymentMethod,
            }
          : null,
      tripId: trip.id,
      createdAt: now,
      updatedAt: now,
      trip: {
        id: trip.id,
        airlineName: trip.airlineName,
        origin: trip.origin,
        destination: trip.destination,
        departureTime: trip.departureTime,
        arrivalTime: trip.arrivalTime,
        infantPrice: trip.infantPrice,
      },
      seats: bookingSeats,
      statusHistory: [initialHistory],
      latestSupervisorNote: null,
      passengers: [],
    };

    this.updateLatestSupervisorNoteInPlace(booking);
    this.bookings.set(booking.id, booking);

    if (isAgency && this.emailService) {
      await this.emailService.sendAgencyBookingCapturedEmail({
        agencyName: user.name,
        agencyEmail: user.email,
        bookingReference: booking.referenceCode,
        travelerName: booking.travelerName,
        travelerEmail: booking.travelerEmail,
        travelerPhone: booking.travelerPhone,
        trip: {
          airlineName: booking.trip.airlineName,
          origin: booking.trip.origin,
          destination: booking.trip.destination,
          departureTime: booking.trip.departureTime,
          arrivalTime: booking.trip.arrivalTime,
        },
      });
    }

    return this.clone(booking);
  }

  getStoredBooking(id: string): BookingResponseDto | undefined {
    const booking = this.bookings.get(id);
    return booking ? this.clone(booking) : undefined;
  }

  listAll(): BookingResponseDto[] {
    return [...this.bookings.values()].map((booking) => this.clone(booking));
  }

  async findAll(
    user: SanitizedUser,
    query?: Partial<{
      page?: number;
      pageSize?: number;
      status?: BookingStatus;
      channel?: BookingChannel;
    }>,
  ): Promise<{
    data: BookingResponseDto[];
    meta: { page: number; pageSize: number; totalItems: number; totalPages: number };
    summary: { statusCounts: Array<{ status: BookingStatus; count: number }> };
  }> {
    let relevant = [...this.bookings.values()].filter(
      (booking) => user.role === Role.SUPERADMIN || booking.userId === user.id,
    );

    if (query?.status) {
      relevant = relevant.filter((booking) => booking.status === query.status);
    }

    if (query?.channel) {
      relevant = relevant.filter((booking) => booking.channel === query.channel);
    }

    const page = query?.page && query.page > 0 ? query.page : 1;
    const pageSize = query?.pageSize && query.pageSize > 0 ? query.pageSize : relevant.length || 1;
    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    const paginated = relevant.slice(start, end).map((booking) => this.clone(booking));

    const totalItems = relevant.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

    const statusCountsMap = new Map<BookingStatus, number>();
    for (const booking of relevant) {
      statusCountsMap.set(booking.status, (statusCountsMap.get(booking.status) ?? 0) + 1);
    }

    const summary = {
      statusCounts: Array.from(statusCountsMap.entries()).map(([status, count]) => ({
        status,
        count,
      })),
    };

    return {
      data: paginated,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages,
      },
      summary,
    };
  }

  async getAgencyReport(
    user: SanitizedUser,
    query: AgencyBookingReportQueryDto,
  ): Promise<AgencyBookingReportDto> {
    if (user.role !== Role.SUPERADMIN && user.role !== Role.AGENCY) {
      throw new ForbiddenException('Only agencies and superadmins can access the agency report.');
    }

    const channel = query.channel ?? BookingChannel.AGENCY_PORTAL;

    let filtered = [...this.bookings.values()].filter((booking) => booking.channel === channel);

    if (user.role === Role.AGENCY) {
      filtered = filtered.filter((booking) => booking.userId === user.id);
    }

    if (user.role === Role.SUPERADMIN && query.agencyId) {
      filtered = filtered.filter((booking) => booking.userId === query.agencyId);
    }

    if (query.status) {
      filtered = filtered.filter((booking) => booking.status === query.status);
    }

    if (query.minimumSeatCount !== undefined && query.minimumSeatCount !== null) {
      filtered = filtered.filter((booking) => booking.seatCount >= query.minimumSeatCount);
    }

    if (query.fromDate) {
      const from = new Date(query.fromDate);
      if (!Number.isNaN(from.getTime())) {
        filtered = filtered.filter((booking) => booking.createdAt >= from);
      }
    }

    if (query.toDate) {
      const to = new Date(query.toDate);
      if (!Number.isNaN(to.getTime())) {
        filtered = filtered.filter((booking) => booking.createdAt <= to);
      }
    }

    if (query.search?.trim()) {
      const term = query.search.trim().toLowerCase();
      filtered = filtered.filter((booking) => {
        const haystack = [
          booking.referenceCode,
          booking.travelerName ?? '',
          booking.travelerEmail ?? '',
          booking.travelerPhone ?? '',
          booking.offlineReference ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(term);
      });
    }

    filtered.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const total = filtered.length;
    const page = query.page && query.page > 0 ? query.page : 1;
    const pageSize = query.pageSize && query.pageSize > 0 ? query.pageSize : Math.max(total, 1);
    const start = (page - 1) * pageSize;
    const paginated = filtered.slice(start, start + pageSize);

    const rows: AgencyBookingReportRowDto[] = paginated.map((booking) => {
      const clone = this.clone(booking);
      return {
        id: clone.id,
        referenceCode: clone.referenceCode,
        status: clone.status,
        totalAmount: clone.totalAmount,
        currency: clone.currency,
        seatCount: clone.seatCount,
        travelerName: clone.travelerName ?? null,
        travelerEmail: clone.travelerEmail ?? null,
        travelerPhone: clone.travelerPhone ?? null,
        offlineReference: clone.offlineReference ?? null,
        agencyNotes: clone.agencyNotes ?? null,
        offline: clone.offline ? { ...clone.offline } : null,
        createdAt: clone.createdAt,
        latestSupervisorNote: clone.latestSupervisorNote ?? null,
      } satisfies AgencyBookingReportRowDto;
    });

    const summary: AgencyBookingReportSummaryDto = {
      totalBookings: total,
      totalGrossAmount: filtered.reduce((sum, booking) => sum + booking.totalAmount, 0),
      totalSeatCount: filtered.reduce((sum, booking) => sum + booking.seatCount, 0),
      pendingReviewCount: filtered.filter(
        (booking) => booking.status === BookingStatus.ADMIN_REVIEW,
      ).length,
      confirmedCount: filtered.filter((booking) => booking.status === BookingStatus.CONFIRMED)
        .length,
      cancelledCount: filtered.filter((booking) => booking.status === BookingStatus.CANCELLED)
        .length,
      rejectedCount: filtered.filter((booking) => booking.status === BookingStatus.REJECTED).length,
    } satisfies AgencyBookingReportSummaryDto;

    const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;
    const meta: AgencyBookingReportDto['meta'] = {
      page,
      pageSize,
      totalItems: total,
      totalPages,
    };

    return {
      data: rows,
      meta,
      summary,
    };
  }

  async findOne(user: SanitizedUser, bookingId: string): Promise<BookingResponseDto> {
    const booking = this.bookings.get(bookingId);

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this booking.');
    }

    return this.clone(booking);
  }

  async escalatePendingBookingToAdminReview(bookingId: string, note: string): Promise<void> {
    await this.applySystemStatus(bookingId, BookingStatus.ADMIN_REVIEW, note);

    const booking = this.bookings.get(bookingId);
    if (booking && this.emailService) {
      const ownerEmail = booking.statusHistory[0]?.actor?.email ?? 'traveler@example.com';
      await this.emailService.sendBookingStatusUpdateEmail(
        ownerEmail,
        booking.referenceCode,
        BookingStatus.ADMIN_REVIEW,
        note,
      );
    }
  }

  async expirePendingBooking(bookingId: string, note: string): Promise<boolean> {
    const booking = this.bookings.get(bookingId);

    if (!booking || booking.status !== BookingStatus.PENDING_PAYMENT) {
      return false;
    }

    await this.releaseSeats(booking);

    const entry = this.buildHistoryEntry({
      bookingId,
      previousStatus: booking.status,
      newStatus: BookingStatus.CANCELLED,
      trigger: BookingStatusTrigger.SYSTEM,
      note,
    });

    booking.status = BookingStatus.CANCELLED;
    booking.updatedAt = new Date(entry.createdAt);
    booking.statusHistory.push(entry);
    this.updateLatestSupervisorNoteInPlace(booking);
    this.bookings.set(booking.id, booking);

    if (this.emailService) {
      const ownerEmail = this.getBookingOwnerEmail(booking);
      if (ownerEmail) {
        await this.emailService.sendBookingStatusUpdateEmail(
          ownerEmail,
          booking.referenceCode,
          BookingStatus.CANCELLED,
          note,
        );
      }
    }

    return true;
  }

  async listStatusHistory(
    user: SanitizedUser,
    bookingId: string,
  ): Promise<BookingStatusHistoryResponseDto[]> {
    const booking = await this.findOne(user, bookingId);
    return booking.statusHistory.map((entry) => this.cloneHistoryEntry(entry));
  }

  async updateStatus(
    user: SanitizedUser,
    bookingId: string,
    dto: UpdateBookingStatusDto,
  ): Promise<BookingResponseDto> {
    if (user.role !== Role.SUPERADMIN) {
      throw new ForbiddenException('Only super administrators can update booking statuses.');
    }

    const booking = this.bookings.get(bookingId);

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (booking.status === dto.status) {
      throw new BadRequestException('Booking already has the requested status.');
    }

    const allowed = MOCK_ADMIN_TRANSITIONS[booking.status] ?? [];
    if (!allowed.includes(dto.status)) {
      throw new BadRequestException('Transition not permitted for this booking state.');
    }

    if (RELEASE_STATUS_SET.has(dto.status)) {
      await this.releaseSeats(booking);
    }

    const entry = this.buildHistoryEntry({
      bookingId,
      previousStatus: booking.status,
      newStatus: dto.status,
      trigger: BookingStatusTrigger.ADMIN,
      actor: user,
      note: dto.note,
    });

    booking.status = dto.status;
    booking.updatedAt = new Date(entry.createdAt);
    booking.statusHistory.push(entry);
    this.updateLatestSupervisorNoteInPlace(booking);
    this.bookings.set(booking.id, booking);

    const ownerEmail = this.getBookingOwnerEmail(booking);
    if (this.emailService && ownerEmail) {
      await this.emailService.sendBookingStatusUpdateEmail(
        ownerEmail,
        booking.referenceCode,
        booking.status,
        dto.note,
      );
    }

    return this.clone(booking);
  }

  async cancel(user: SanitizedUser, bookingId: string): Promise<BookingResponseDto> {
    const booking = this.bookings.get(bookingId);

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You cannot cancel this booking.');
    }

    const isAgencyOfflinePending =
      booking.channel === BookingChannel.AGENCY_PORTAL &&
      booking.status === BookingStatus.ADMIN_REVIEW;

    if (
      user.role === Role.AGENCY &&
      booking.channel === BookingChannel.AGENCY_PORTAL &&
      booking.status !== BookingStatus.ADMIN_REVIEW
    ) {
      const message =
        booking.status === BookingStatus.CONFIRMED
          ? 'Booking is already confirmed. Please contact support for assistance.'
          : 'Offline booking can no longer be cancelled. Please contact support for assistance.';
      throw new CancellationDeniedException({
        reason:
          booking.status === BookingStatus.CONFIRMED
            ? CancellationDenialReason.STATUS_CONFIRMED
            : CancellationDenialReason.STATUS_NOT_ELIGIBLE,
        message,
        nextSteps: 'Contact operations support to manage confirmed agency bookings.',
        context: {
          bookingId: booking.id,
          status: booking.status,
          channel: booking.channel,
        },
      });
    }

    const canCancel =
      booking.status === BookingStatus.PENDING_PAYMENT ||
      (isAgencyOfflinePending && (user.role === Role.AGENCY || user.role === Role.SUPERADMIN));

    if (!canCancel) {
      throw new CancellationDeniedException({
        reason: CancellationDenialReason.STATUS_NOT_ELIGIBLE,
        message: 'Only pending or offline agency bookings awaiting review can be cancelled.',
        nextSteps: 'Reach out to support to escalate the request.',
        context: {
          bookingId: booking.id,
          status: booking.status,
          channel: booking.channel,
        },
      });
    }

    await this.releaseSeats(booking);

    const entry = this.buildHistoryEntry({
      bookingId,
      previousStatus: booking.status,
      newStatus: BookingStatus.CANCELLED,
      trigger:
        user.role === Role.SUPERADMIN ? BookingStatusTrigger.ADMIN : BookingStatusTrigger.USER,
      actor: user,
      note:
        user.role === Role.SUPERADMIN
          ? 'Booking cancelled by an administrator.'
          : user.role === Role.AGENCY
            ? 'Booking cancelled by agency.'
            : 'Booking cancelled by traveler.',
    });

    booking.status = BookingStatus.CANCELLED;
    booking.updatedAt = new Date(entry.createdAt);
    booking.statusHistory.push(entry);
    this.updateLatestSupervisorNoteInPlace(booking);
    this.bookings.set(booking.id, booking);

    return this.clone(booking);
  }

  async applySystemStatus(bookingId: string, status: BookingStatus, note: string): Promise<void> {
    const booking = this.bookings.get(bookingId);

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (booking.status === status) {
      return;
    }

    if (booking.status !== BookingStatus.PENDING_PAYMENT) {
      return;
    }

    const entry = this.buildHistoryEntry({
      bookingId,
      previousStatus: booking.status,
      newStatus: status,
      trigger: BookingStatusTrigger.SYSTEM,
      note,
    });

    booking.status = status;
    booking.updatedAt = new Date(entry.createdAt);
    booking.statusHistory.push(entry);
    this.updateLatestSupervisorNoteInPlace(booking);
    this.bookings.set(booking.id, booking);
  }

  reset() {
    this.bookings.clear();
  }

  private getBookingOwnerEmail(booking: BookingResponseDto): string | null {
    const initialEntry = booking.statusHistory[0];
    return initialEntry?.actor?.email ?? null;
  }

  private async releaseSeats(booking: BookingResponseDto): Promise<void> {
    const trip = await this.tripsService.getTripById(booking.tripId);

    booking.seats.forEach((seat) => {
      const tripSeat = trip.seatMap.find((item) => item.id === seat.tripSeatId);
      if (tripSeat) {
        tripSeat.isAvailable = true;
      }
    });

    trip.availableSeats = Math.min(trip.totalSeats, trip.availableSeats + booking.seats.length);
  }

  private buildHistoryEntry(params: {
    bookingId: string;
    previousStatus: BookingStatus | null;
    newStatus: BookingStatus;
    trigger: BookingStatusTrigger;
    actor?: SanitizedUser | null;
    note?: string | null;
    createdAt?: Date;
  }): BookingStatusHistoryResponseDto {
    const createdAt = params.createdAt ? new Date(params.createdAt) : new Date();
    return {
      id: randomUUID(),
      bookingId: params.bookingId,
      previousStatus: params.previousStatus,
      status: params.newStatus,
      trigger: params.trigger,
      note: params.note ?? null,
      actor: params.actor
        ? {
            id: params.actor.id,
            email: params.actor.email,
            name: params.actor.name,
            role: params.actor.role,
          }
        : null,
      createdAt,
    };
  }

  private computeLatestSupervisorNote(
    history: BookingStatusHistoryResponseDto[],
  ): BookingResponseDto['latestSupervisorNote'] {
    const adminEntries = [...history]
      .filter((entry) => entry.trigger === BookingStatusTrigger.ADMIN)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const latest = adminEntries[0];

    if (!latest) {
      return null;
    }

    return {
      note: latest.note ?? null,
      createdAt: new Date(latest.createdAt),
      supervisor: latest.actor ? { ...latest.actor } : null,
    };
  }

  private updateLatestSupervisorNoteInPlace(booking: BookingResponseDto): void {
    booking.latestSupervisorNote = this.computeLatestSupervisorNote(booking.statusHistory);
  }

  private clone(booking: BookingResponseDto): BookingResponseDto {
    const cloned: BookingResponseDto = {
      ...booking,
      createdAt: new Date(booking.createdAt),
      updatedAt: new Date(booking.updatedAt),
      offline: booking.offline ? { ...booking.offline } : null,
      trip: {
        ...booking.trip,
        departureTime: new Date(booking.trip.departureTime),
        arrivalTime: new Date(booking.trip.arrivalTime),
      },
      seats: booking.seats.map((seat) => ({ ...seat })),
      statusHistory: booking.statusHistory.map((entry) => this.cloneHistoryEntry(entry)),
    };

    this.updateLatestSupervisorNoteInPlace(cloned);

    return cloned;
  }

  private cloneHistoryEntry(
    entry: BookingStatusHistoryResponseDto,
  ): BookingStatusHistoryResponseDto {
    return {
      ...entry,
      createdAt: new Date(entry.createdAt),
      actor: entry.actor ? { ...entry.actor } : null,
    };
  }
}

class MockBookingDocumentsService {
  private readonly documents = new Map<string, BookingDocumentResponseDto[]>();
  private readonly fileBlobs = new Map<string, Buffer>();
  constructor(private readonly bookingsService: MockBookingsService) {}

  async uploadDocument(
    user: SanitizedUser,
    bookingId: string,
    dto: UploadBookingDocumentDto,
    file: Express.Multer.File,
  ): Promise<BookingDocumentResponseDto> {
    const booking = this.ensureAccess(user, bookingId);

    if (!file) {
      throw new BadRequestException('An attachment is required.');
    }

    const now = new Date();
    const documentId = randomUUID();
    const document: BookingDocumentResponseDto = {
      id: documentId,
      bookingId: booking.id,
      type: dto.type ?? BookingDocumentType.OTHER,
      originalFilename: file.originalname,
      mimeType: file.mimetype || 'application/octet-stream',
      size: file.size,
      downloadUrl: `/api/v1/bookings/${booking.id}/documents/${documentId}/download`,
      description: dto.description ?? null,
      createdAt: now,
      uploadedByUserId: user.id,
    };

    const existing = this.documents.get(booking.id) ?? [];
    existing.unshift(document);
    this.documents.set(booking.id, existing);
    this.fileBlobs.set(document.id, Buffer.from(file.buffer));

    return this.clone(document);
  }

  async listDocuments(
    user: SanitizedUser,
    bookingId: string,
  ): Promise<BookingDocumentResponseDto[]> {
    const booking = this.ensureAccess(user, bookingId);
    const documents = this.documents.get(booking.id) ?? [];
    return documents.map((doc) => this.clone(doc));
  }

  async getDocument(
    user: SanitizedUser,
    bookingId: string,
    documentId: string,
  ): Promise<BookingDocumentResponseDto> {
    const booking = this.ensureAccess(user, bookingId);
    const document = (this.documents.get(booking.id) ?? []).find((item) => item.id === documentId);

    if (!document) {
      throw new NotFoundException('Document not found.');
    }

    return this.clone(document);
  }

  async getDocumentStream(
    user: SanitizedUser,
    bookingId: string,
    documentId: string,
  ): Promise<{ document: BookingDocumentResponseDto; stream: Readable }> {
    const document = await this.getDocument(user, bookingId, documentId);
    const blob = this.fileBlobs.get(document.id);

    if (!blob) {
      throw new NotFoundException('Stored document is missing.');
    }

    return {
      document,
      stream: Readable.from(blob),
    };
  }

  async deleteDocument(
    user: SanitizedUser,
    bookingId: string,
    documentId: string,
  ): Promise<BookingDocumentResponseDto> {
    const booking = this.ensureAccess(user, bookingId);
    const documents = this.documents.get(booking.id) ?? [];
    const index = documents.findIndex((item) => item.id === documentId);

    if (index === -1) {
      throw new NotFoundException('Document not found.');
    }

    const [removed] = documents.splice(index, 1);
    this.documents.set(booking.id, documents);
    this.fileBlobs.delete(removed.id);

    return this.clone(removed);
  }

  reset() {
    this.documents.clear();
    this.fileBlobs.clear();
  }

  private ensureAccess(user: SanitizedUser, bookingId: string): BookingResponseDto {
    const booking = this.bookingsService.getStoredBooking(bookingId);

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this booking.');
    }

    return booking;
  }

  private clone(document: BookingDocumentResponseDto): BookingDocumentResponseDto {
    return {
      ...document,
      createdAt: new Date(document.createdAt),
    };
  }
}

class MockInvoicesService {
  private readonly invoices = new Map<string, InvoiceResponseDto[]>();

  constructor(private readonly bookingsService: MockBookingsService) {}

  async generateInvoice(
    user: SanitizedUser,
    bookingId: string,
    dto: GenerateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    const booking = this.ensureAccess(user, bookingId);

    if (booking.status === BookingStatus.CANCELLED) {
      throw new BadRequestException('Cancelled bookings cannot be invoiced.');
    }

    const existingActive = (this.invoices.get(booking.id) ?? []).find(
      (invoice) => invoice.status !== InvoiceStatus.VOID,
    );

    if (existingActive) {
      throw new BadRequestException('An active invoice already exists for this booking.');
    }

    if (!booking.seats.length) {
      throw new BadRequestException('Booking is missing seat details for invoicing.');
    }

    const issueDate = new Date();
    let dueDate: Date | null = null;

    if (dto.dueDate) {
      const parsed = new Date(dto.dueDate);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('dueDate must be a valid ISO-8601 timestamp.');
      }

      if (parsed.getTime() < issueDate.getTime()) {
        throw new BadRequestException('dueDate must not precede the issue date.');
      }

      dueDate = parsed;
    }

    if (!dueDate) {
      dueDate = new Date(issueDate.getTime() + 7 * 24 * 60 * 60 * 1000);
    }

    const taxRate = dto.taxRate ?? 0;

    const subtotal = booking.seats.reduce((sum, seat) => sum + seat.effectivePrice, 0);
    const subtotalRounded = Number(subtotal.toFixed(2));
    const tax = Number(((subtotalRounded * taxRate) / 100).toFixed(2));
    const total = Number((subtotalRounded + tax).toFixed(2));

    const lineItems = booking.seats.map((seat) => ({
      id: randomUUID(),
      description: `Seat ${seat.seatNumber}`,
      quantity: 1,
      unitPrice: Number(seat.effectivePrice.toFixed(2)),
      total: Number(seat.effectivePrice.toFixed(2)),
      createdAt: issueDate,
    }));

    const invoice: InvoiceResponseDto = {
      id: randomUUID(),
      bookingId: booking.id,
      invoiceNumber: `INV-${randomUUID().slice(0, 8).toUpperCase()}`,
      issueDate,
      dueDate,
      subtotal: subtotalRounded,
      tax,
      total,
      currency: booking.currency,
      status: InvoiceStatus.ISSUED,
      notes: dto.notes ?? null,
      createdAt: issueDate,
      updatedAt: issueDate,
      lineItems,
    };

    const existing = this.invoices.get(booking.id) ?? [];
    existing.unshift(invoice);
    this.invoices.set(booking.id, existing);

    return this.clone(invoice);
  }

  async listInvoices(user: SanitizedUser, bookingId: string): Promise<InvoiceResponseDto[]> {
    const booking = this.ensureAccess(user, bookingId);
    return (this.invoices.get(booking.id) ?? []).map((invoice) => this.clone(invoice));
  }

  async getInvoice(
    user: SanitizedUser,
    bookingId: string,
    invoiceId: string,
  ): Promise<InvoiceResponseDto> {
    const booking = this.ensureAccess(user, bookingId);
    const invoice = (this.invoices.get(booking.id) ?? []).find((item) => item.id === invoiceId);

    if (!invoice) {
      throw new NotFoundException('Invoice not found.');
    }

    return this.clone(invoice);
  }

  reset() {
    this.invoices.clear();
  }

  private ensureAccess(user: SanitizedUser, bookingId: string): BookingResponseDto {
    const booking = this.bookingsService.getStoredBooking(bookingId);

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this booking.');
    }

    return booking;
  }

  private clone(invoice: InvoiceResponseDto): InvoiceResponseDto {
    return {
      ...invoice,
      issueDate: new Date(invoice.issueDate),
      dueDate: invoice.dueDate ? new Date(invoice.dueDate) : null,
      createdAt: new Date(invoice.createdAt),
      updatedAt: new Date(invoice.updatedAt),
      lineItems: invoice.lineItems.map((item) => ({
        ...item,
        createdAt: new Date(item.createdAt),
      })),
    };
  }
}

class MockPaymentsService {
  private readonly payments = new Map<string, PaymentResponseDto[]>();

  constructor(
    private readonly bookingsService: MockBookingsService,
    private readonly emailService?: MockEmailService,
    private readonly usersService?: MockUsersService,
  ) {}

  async createPaymentIntent(
    user: SanitizedUser,
    bookingId: string,
    dto: CreatePaymentIntentDto,
  ): Promise<PaymentResponseDto> {
    const booking = this.ensureAccess(user, bookingId);

    if (booking.status !== BookingStatus.PENDING_PAYMENT) {
      throw new BadRequestException('Payments can only be initiated for pending bookings.');
    }

    const existingActive = (this.payments.get(booking.id) ?? []).find(
      (payment) =>
        payment.status === PaymentStatus.PENDING || payment.status === PaymentStatus.SUCCESS,
    );

    if (existingActive) {
      if (existingActive.status === PaymentStatus.SUCCESS) {
        throw new BadRequestException('Booking already has a successful payment.');
      }

      return this.clone(existingActive);
    }

    const now = new Date();
    const customerEmail = dto.email ?? 'traveler@example.com';
    const payment: PaymentResponseDto = {
      id: randomUUID(),
      bookingId: booking.id,
      provider: PaymentProvider.PAYMOB,
      status: PaymentStatus.PENDING,
      amount: booking.totalAmount,
      currency: booking.currency,
      redirectUrl: `https://paymob.example/iframe/${randomUUID()}?customer=${encodeURIComponent(customerEmail)}`,
      providerOrderId: booking.referenceCode,
      providerPaymentId: null,
      paymentKey: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };

    const payments = this.payments.get(booking.id) ?? [];
    payments.unshift(payment);
    this.payments.set(booking.id, payments);

    return this.clone(payment);
  }

  async listPayments(user: SanitizedUser, bookingId: string): Promise<PaymentResponseDto[]> {
    const booking = this.ensureAccess(user, bookingId);
    return (this.payments.get(booking.id) ?? []).map((payment) => this.clone(payment));
  }

  async handlePaymobWebhook(
    _signature: string,
    payload: PaymobWebhookDto,
  ): Promise<PaymentResponseDto> {
    const merchantOrderId = payload.obj.order?.merchant_order_id;

    if (!merchantOrderId) {
      throw new BadRequestException('Webhook missing merchant order id.');
    }

    const paymentEntry = [...this.payments.values()]
      .flat()
      .find((payment) => payment.providerOrderId === merchantOrderId);

    if (!paymentEntry) {
      throw new NotFoundException('Payment not found for provided order id.');
    }

    const payments = this.payments.get(paymentEntry.bookingId) ?? [];
    const index = payments.findIndex((payment) => payment.id === paymentEntry.id);

    const now = new Date();
    const status =
      payload.obj.success && !payload.obj.pending
        ? PaymentStatus.SUCCESS
        : payload.obj.pending
          ? PaymentStatus.PENDING
          : PaymentStatus.FAILED;

    const updatedPayment: PaymentResponseDto = {
      ...paymentEntry,
      status,
      providerPaymentId: payload.obj.id.toString(),
      updatedAt: now,
    };

    payments[index] = updatedPayment;
    this.payments.set(paymentEntry.bookingId, payments);

    if (status === PaymentStatus.SUCCESS) {
      await this.bookingsService.applySystemStatus(
        paymentEntry.bookingId,
        BookingStatus.PAYMENT_SUBMITTED,
        'Payment confirmed via Paymob webhook.',
      );

      if (this.emailService) {
        const booking = this.bookingsService.getStoredBooking(paymentEntry.bookingId);
        let ownerEmail = booking?.statusHistory[0]?.actor?.email ?? null;

        if (!ownerEmail && booking && this.usersService) {
          const owner = await this.usersService.findById(booking.userId);
          ownerEmail = owner?.email ?? null;
        }

        ownerEmail = ownerEmail ?? 'traveler@example.com';

        if (booking && ownerEmail) {
          await this.emailService.sendBookingPaymentConfirmationEmail({
            to: ownerEmail,
            referenceCode: booking.referenceCode,
            totalAmount: booking.totalAmount,
            currency: booking.currency,
            seatCount: booking.seatCount,
            airlineName: booking.trip.airlineName,
            origin: booking.trip.origin,
            destination: booking.trip.destination,
            departureTime: new Date(booking.trip.departureTime),
            arrivalTime: new Date(booking.trip.arrivalTime),
          });
        }
      }
    }

    return this.clone(updatedPayment);
  }

  reset() {
    this.payments.clear();
  }

  private ensureAccess(user: SanitizedUser, bookingId: string): BookingResponseDto {
    const booking = this.bookingsService.getStoredBooking(bookingId);

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this booking.');
    }

    return booking;
  }

  private clone(payment: PaymentResponseDto): PaymentResponseDto {
    return {
      ...payment,
      createdAt: new Date(payment.createdAt),
      updatedAt: new Date(payment.updatedAt),
    };
  }
}

class MockAnalyticsService {
  private overview: AnalyticsOverviewDto = this.defaultOverview();
  private operationsSnapshot: AnalyticsOperationsSnapshotDto = this.defaultOperationsSnapshot();
  private performance: AnalyticsPerformanceDto = this.defaultPerformance();
  private agencyPerformance: AnalyticsAgencyPerformanceDto = this.defaultAgencyPerformance();
  private forecast: AnalyticsForecastDto = this.defaultForecast();
  private lastRequestedDays = 7;
  private lastPerformanceDays = 30;
  private lastAgencyPerformanceDays = 30;
  private lastForecastWindowDays = 30;
  private lastForecastDays = 14;

  async getOverview(days = 7): Promise<AnalyticsOverviewDto> {
    this.lastRequestedDays = days;
    return this.clone(this.overview);
  }

  setOverview(overview: AnalyticsOverviewDto) {
    this.overview = this.clone(overview);
  }

  getLastRequestedDays(): number {
    return this.lastRequestedDays;
  }

  async getOperationsSnapshot(): Promise<AnalyticsOperationsSnapshotDto> {
    return this.cloneOperations(this.operationsSnapshot);
  }

  setOperationsSnapshot(snapshot: AnalyticsOperationsSnapshotDto) {
    this.operationsSnapshot = this.cloneOperations(snapshot);
  }

  async getPerformance(days = 30): Promise<AnalyticsPerformanceDto> {
    this.lastPerformanceDays = days;
    return this.clonePerformance(this.performance);
  }

  setPerformance(snapshot: AnalyticsPerformanceDto) {
    this.performance = this.clonePerformance(snapshot);
  }

  getLastPerformanceDays(): number {
    return this.lastPerformanceDays;
  }

  async getAgencyPerformance(days = 30): Promise<AnalyticsAgencyPerformanceDto> {
    this.lastAgencyPerformanceDays = days;
    return this.cloneAgencyPerformance(this.agencyPerformance);
  }

  setAgencyPerformance(snapshot: AnalyticsAgencyPerformanceDto) {
    this.agencyPerformance = this.cloneAgencyPerformance(snapshot);
  }

  getLastAgencyPerformanceDays(): number {
    return this.lastAgencyPerformanceDays;
  }

  async getForecast(windowDays = 30, forecastDays = 14): Promise<AnalyticsForecastDto> {
    this.lastForecastWindowDays = windowDays;
    this.lastForecastDays = forecastDays;
    return this.cloneForecast(this.forecast);
  }

  setForecast(forecast: AnalyticsForecastDto) {
    this.forecast = this.cloneForecast(forecast);
  }

  getLastForecastWindowDays(): number {
    return this.lastForecastWindowDays;
  }

  getLastForecastDays(): number {
    return this.lastForecastDays;
  }

  reset() {
    this.overview = this.defaultOverview();
    this.operationsSnapshot = this.defaultOperationsSnapshot();
    this.performance = this.defaultPerformance();
    this.agencyPerformance = this.defaultAgencyPerformance();
    this.forecast = this.defaultForecast();
    this.lastRequestedDays = 7;
    this.lastPerformanceDays = 30;
    this.lastAgencyPerformanceDays = 30;
    this.lastForecastWindowDays = 30;
    this.lastForecastDays = 14;
  }

  private defaultOverview(): AnalyticsOverviewDto {
    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - 6);
    from.setUTCHours(0, 0, 0, 0);

    return {
      range: {
        from: from.toISOString(),
        to: now.toISOString(),
      },
      bookingTotals: {
        total: 0,
        active: 0,
        confirmed: 0,
        cancelled: 0,
      },
      channelBreakdown: [
        {
          channel: BookingChannel.TRAVELER_PORTAL,
          count: 0,
        },
        {
          channel: BookingChannel.AGENCY_PORTAL,
          count: 0,
        },
      ],
      bookingTrend: [],
      revenueTotals: [],
      revenueTrend: [],
    };
  }

  private clone(source: AnalyticsOverviewDto): AnalyticsOverviewDto {
    return JSON.parse(JSON.stringify(source)) as AnalyticsOverviewDto;
  }

  private defaultOperationsSnapshot(): AnalyticsOperationsSnapshotDto {
    return {
      bookingQueue: {
        pendingPayment: 0,
        paymentSubmitted: 0,
        adminReview: 0,
        offlineFollowup: 0,
      },
      documentsQueue: {
        missing: 0,
        awaitingReview: 0,
      },
      invoicingQueue: {
        draft: 0,
        awaitingPayment: 0,
      },
      paymentsQueue: {
        pending: 0,
        failed: 0,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private cloneOperations(source: AnalyticsOperationsSnapshotDto): AnalyticsOperationsSnapshotDto {
    return JSON.parse(JSON.stringify(source)) as AnalyticsOperationsSnapshotDto;
  }

  private defaultPerformance(): AnalyticsPerformanceDto {
    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - 29);
    from.setUTCHours(0, 0, 0, 0);

    return {
      from: from.toISOString(),
      to: now.toISOString(),
      bookings: {
        total: 0,
        confirmed: 0,
        cancelled: 0,
        confirmedRate: 0,
      },
      payments: {
        success: 0,
        failed: 0,
        pending: 0,
        successRate: 0,
      },
      topRoutes: [],
      averageConfirmationHours: 0,
    };
  }

  private clonePerformance(source: AnalyticsPerformanceDto): AnalyticsPerformanceDto {
    return JSON.parse(JSON.stringify(source)) as AnalyticsPerformanceDto;
  }

  private defaultAgencyPerformance(): AnalyticsAgencyPerformanceDto {
    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - 29);
    from.setUTCHours(0, 0, 0, 0);

    return {
      from: from.toISOString(),
      to: now.toISOString(),
      agencies: [],
    };
  }

  private cloneAgencyPerformance(
    source: AnalyticsAgencyPerformanceDto,
  ): AnalyticsAgencyPerformanceDto {
    return JSON.parse(JSON.stringify(source)) as AnalyticsAgencyPerformanceDto;
  }

  private defaultForecast(): AnalyticsForecastDto {
    const now = new Date();
    const from = new Date(now);
    from.setUTCDate(from.getUTCDate() - 29);
    from.setUTCHours(0, 0, 0, 0);

    return {
      from: from.toISOString(),
      to: now.toISOString(),
      generatedAt: now.toISOString(),
      history: [],
      forecast: [],
    };
  }

  private cloneForecast(source: AnalyticsForecastDto): AnalyticsForecastDto {
    return JSON.parse(JSON.stringify(source)) as AnalyticsForecastDto;
  }
}

describe('Auth & Users (e2e)', () => {
  let app: INestApplication;
  let mockUsersService: MockUsersService;
  let mockPasswordResetService: MockPasswordResetService;
  let mockEmailService: MockEmailService;
  let mockTripsService: MockTripsService;
  let mockBookingsService: MockBookingsService;
  let mockBookingDocumentsService: MockBookingDocumentsService;
  let mockInvoicesService: MockInvoicesService;
  let mockPaymentsService: MockPaymentsService;
  let mockAnalyticsService: MockAnalyticsService;
  let bookingMaintenanceService: BookingMaintenanceService;
  let mockPrismaService: MockPrismaService;
  let mockEmailVerificationService: MockEmailVerificationService;

  beforeAll(async () => {
    process.env.PASSWORD_RESET_URL = 'https://frontend.example.com/reset';
    process.env.EMAIL_VERIFICATION_URL = 'https://frontend.example.com/verify';

  mockUsersService = new MockUsersService();
  mockPasswordResetService = new MockPasswordResetService(mockUsersService);
  mockEmailVerificationService = new MockEmailVerificationService(mockUsersService);
  mockUsersService.setEmailVerificationService(mockEmailVerificationService);
  mockEmailService = new MockEmailService();
  mockUsersService.setEmailService(mockEmailService);
    mockTripsService = new MockTripsService();
    mockBookingsService = new MockBookingsService(mockTripsService, mockEmailService);
    mockBookingDocumentsService = new MockBookingDocumentsService(mockBookingsService);
    mockInvoicesService = new MockInvoicesService(mockBookingsService);
    mockPaymentsService = new MockPaymentsService(
      mockBookingsService,
      mockEmailService,
      mockUsersService,
    );
    mockAnalyticsService = new MockAnalyticsService();
    mockPrismaService = new MockPrismaService();

    const moduleBuilder = Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrismaService)
      .overrideProvider(UsersService)
      .useValue(mockUsersService)
      .overrideProvider(PasswordResetService)
      .useValue(mockPasswordResetService)
      .overrideProvider(EmailVerificationService)
      .useValue(mockEmailVerificationService)
      .overrideProvider(EmailService)
      .useValue(mockEmailService)
      .overrideProvider(TripsService)
      .useValue(mockTripsService)
      .overrideProvider(AnalyticsService)
      .useValue(mockAnalyticsService);

    moduleBuilder.overrideProvider(BookingsService).useValue(mockBookingsService);
    moduleBuilder.overrideProvider(BookingDocumentsService).useValue(mockBookingDocumentsService);
    moduleBuilder.overrideProvider(InvoicesService).useValue(mockInvoicesService);
    moduleBuilder.overrideProvider(PaymentsService).useValue(mockPaymentsService);
    mockPrismaService.setBookingsService(mockBookingsService);

    const moduleFixture: TestingModule = await moduleBuilder.compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix(API_PREFIX.slice(1));
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    bookingMaintenanceService = app.get(BookingMaintenanceService);
  });

  it('exposes Prometheus metrics without authentication', async () => {
    const response = await request(app.getHttpServer()).get(api('/monitoring/metrics')).expect(200);

    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.text).toContain('process_cpu_user_seconds_total');
  });

  beforeEach(() => {
    mockEmailService.sent.length = 0;
    mockEmailService.verifications.length = 0;
    mockEmailService.statusUpdates.length = 0;
    mockEmailService.paymentConfirmations.length = 0;
    mockEmailService.agencyAlerts.length = 0;
  mockEmailService.agencyOnboarding.length = 0;
    mockTripsService.reset();
    mockBookingsService.reset();
    mockBookingDocumentsService.reset();
    mockInvoicesService.reset();
    mockPaymentsService.reset();
    mockAnalyticsService.reset();
    mockEmailVerificationService.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('searches user by phone number', async () => {
    const email = 'phone-test@example.com';
    const password = 'TestP@ss123!';
    const phone = '+201234567890';

    const hashedPassword = await bcrypt.hash(password, 10);
    const testUser = await mockUsersService.create({
      email,
      name: 'Phone Test User',
      password: hashedPassword,
      role: Role.USER,
    });

    await mockUsersService.setPhone(testUser.id, phone);

    // Test 1: Complete phone number search
    const completeSearchResponse = await request(app.getHttpServer())
      .post(api('/users/search-by-phone'))
      .send({ phone })
      .expect(200);

    expect(completeSearchResponse.body).toMatchObject({
      id: testUser.id,
      email,
      name: 'Phone Test User',
      role: 'USER',
      phone,
      emailVerified: true,
    });
    expect(completeSearchResponse.body.createdAt).toBeDefined();

    // Test 2: Local format without country code (01234567890 finds +201234567890)
    const localFormatResponse = await request(app.getHttpServer())
      .post(api('/users/search-by-phone'))
      .send({ phone: '01234567890' })
      .expect(200);

    expect(localFormatResponse.body).toMatchObject({
      id: testUser.id,
      phone,
    });

    // Test 3: Partial match (1234 finds phone containing "1234")
    const partialSearchResponse = await request(app.getHttpServer())
      .post(api('/users/search-by-phone'))
      .send({ phone: '1234' })
      .expect(200);

    expect(partialSearchResponse.body).toMatchObject({
      id: testUser.id,
      phone,
    });

    // Test 4: Prefix search (+20123 finds all phones starting with +20123)
    const prefixSearchResponse = await request(app.getHttpServer())
      .post(api('/users/search-by-phone'))
      .send({ phone: '+20123' })
      .expect(200);

    expect(prefixSearchResponse.body).toMatchObject({
      id: testUser.id,
      phone,
    });

    // Test 5: Non-matching phone returns 404
    const wrongPhoneResponse = await request(app.getHttpServer())
      .post(api('/users/search-by-phone'))
      .send({ phone: '+209999999999' })
      .expect(404);

    expect(wrongPhoneResponse.body.message).toContain('not found');
  });

  it('registers a user, logs in, and fetches profile', async () => {
    const email = 'integration@example.com';
    const password = 'P@ssw0rd!';
    const newPassword = 'N3wP@ssw0rd!';

    await request(app.getHttpServer())
      .post(api('/auth/register'))
      .send({ email, password, name: 'Integration Tester' })
      .expect(201);

    expect(mockEmailService.verifications).toHaveLength(1);
    const extractToken = (link: string) => {
      try {
        const url = new URL(link);
        return url.searchParams.get('token') ?? link;
      } catch {
        return link;
      }
    };

    const loginResponse = await request(app.getHttpServer())
      .post(api('/auth/login?role=USER'))
      .send({ email, password })
      .expect(200);

    expect(loginResponse.body).toMatchObject({
      accessToken: expect.any(String),
      user: {
        email,
        name: 'Integration Tester',
        role: 'USER',
        emailVerified: false,
      },
    });
    expect(loginResponse.body.expiresIn).toBe('30d');

    // Profile endpoint allows unverified access with @SkipEmailVerification
    const unverifiedProfileResponse = await request(app.getHttpServer())
      .get(api('/auth/profile'))
      .set('Authorization', `Bearer ${loginResponse.body.accessToken}`)
      .expect(200);

    expect(unverifiedProfileResponse.body.email).toBe(email);
    expect(unverifiedProfileResponse.body.emailVerified).toBe(false);

    // But updating profile requires verification
    await request(app.getHttpServer())
      .patch(api('/users/profile'))
      .set('Authorization', `Bearer ${loginResponse.body.accessToken}`)
      .send({ name: 'Updated Name' })
      .expect(403);

    await request(app.getHttpServer())
      .post(api('/auth/resend-verification'))
      .send({ email })
      .expect(200);

    expect(mockEmailService.verifications).toHaveLength(2);
    const latestVerificationLink = mockEmailService.verifications[1].link;
    const verificationToken = extractToken(latestVerificationLink);

    await request(app.getHttpServer())
      .post(api('/auth/verify-email'))
      .send({ token: verificationToken })
      .expect(200);

    // After verification, need to login again to get updated token with emailVerified: true
    const loginAfterVerification = await request(app.getHttpServer())
      .post(api('/auth/login?role=USER'))
      .send({ email, password })
      .expect(200);

    const verifiedAccessToken = loginAfterVerification.body.accessToken as string;

    const profileResponse = await request(app.getHttpServer())
      .get(api('/auth/profile'))
      .set('Authorization', `Bearer ${verifiedAccessToken}`)
      .expect(200);

    expect(profileResponse.body.email).toBe(email);
    expect(profileResponse.body.role).toBe('USER');
    expect(profileResponse.body.emailVerified).toBe(true);

    await request(app.getHttpServer())
      .patch(api('/users/profile'))
      .set('Authorization', `Bearer ${verifiedAccessToken}`)
      .send({ name: 'Updated Name' })
      .expect(200)
      .expect(({ body }) => {
        expect(body.name).toBe('Updated Name');
      });

    const forgotResponse = await request(app.getHttpServer())
      .post(api('/auth/forgot-password'))
      .send({ email })
      .expect(200);

    expect(forgotResponse.body).toMatchObject({
      message: expect.stringContaining('reset'),
    });

    expect(mockEmailService.sent).toHaveLength(1);
    const resetLink = mockEmailService.sent[0].link;
    const tokenFromLink = extractToken(resetLink);

    await request(app.getHttpServer())
      .post(api('/auth/reset-password'))
      .send({ token: tokenFromLink, newPassword })
      .expect(200)
      .expect(({ body }) => {
        expect(body.message).toContain('reset');
      });

    await request(app.getHttpServer())
      .post(api('/auth/login?role=USER'))
      .send({ email, password })
      .expect(401);

    const loginAfterReset = await request(app.getHttpServer())
      .post(api('/auth/login?role=USER'))
      .send({ email, password: newPassword })
      .expect(200);

    expect(loginAfterReset.body.accessToken).toEqual(expect.any(String));
    expect(loginAfterReset.body.user.emailVerified).toBe(true);

    const userAccessToken = loginAfterReset.body.accessToken as string;
    const departureAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const arrivalAt = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const returnDepartureAt = new Date(arrivalAt.getTime() + 2 * 60 * 60 * 1000);
    const returnArrivalAt = new Date(returnDepartureAt.getTime() + 3 * 60 * 60 * 1000);

    const tripBase = {
      airlineName: 'SkyWays',
      flightNumber: 'SK123',
      direction: TripDirection.OUTBOUND,
      origin: 'Cairo',
      destination: 'Dubai',
      departureDate: formatApiDate(departureAt),
      departureTime: formatApiTime(departureAt),
      arrivalDate: formatApiDate(arrivalAt),
      arrivalTime: formatApiTime(arrivalAt),
      basePrice: 249.99,
      infantPrice: 39.99,
      currency: 'USD',
      totalSeats: 2,
      seats: [
        {
          seatNumber: '1A',
          seatClass: SeatClass.BUSINESS,
          position: SeatPosition.WINDOW,
          priceAdjustment: 0,
          seatPrice: 399.99,
        },
        {
          seatNumber: '1B',
          seatClass: SeatClass.BUSINESS,
          position: SeatPosition.AISLE,
          priceAdjustment: 15,
          seatPrice: 359.99,
        },
      ],
    };

    const tripPayload = {
      ...tripBase,
      returnTrip: {
        departureDate: formatApiDate(returnDepartureAt),
        departureTime: formatApiTime(returnDepartureAt),
        arrivalDate: formatApiDate(returnArrivalAt),
        arrivalTime: formatApiTime(returnArrivalAt),
      },
    };

    await request(app.getHttpServer())
      .post(api('/trips'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .send(tripPayload)
      .expect(403);

    const superAdminEmail = 'admin@example.com';
    const superAdminPassword = 'Sup3rP@ssw0rd!';
    const hashedAdminPassword = await bcrypt.hash(superAdminPassword, 10);
    await mockUsersService.create({
      email: superAdminEmail,
      name: 'Air Broker Admin',
      password: hashedAdminPassword,
      role: Role.SUPERADMIN,
    });

    const superAdminLogin = await request(app.getHttpServer())
      .post(api('/auth/login?role=SUPERADMIN'))
      .send({ email: superAdminEmail, password: superAdminPassword })
      .expect(200);

    expect(superAdminLogin.body.expiresIn).toBe('6h');
    const superAdminAccessToken = superAdminLogin.body.accessToken as string;

    const agencySearchTarget = await mockUsersService.create({
      email: 'vip.agency@example.com',
      name: 'VIP Agency Ops',
      password: await bcrypt.hash('AgencyTemp123!', 10),
      role: Role.AGENCY,
    });
    const travelerSearchTarget = await mockUsersService.create({
      email: 'bruce.client@example.com',
      name: 'Bruce Banner',
      password: await bcrypt.hash('TravelerTemp123!', 10),
      role: Role.USER,
    });

    await request(app.getHttpServer())
      .get(api('/users'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(403);

    const searchResponse = await request(app.getHttpServer())
      .get(api('/users'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .query({ search: 'bruce' })
      .expect(200);

    const searchUsers = searchResponse.body as UserProfileDto[];
    expect(Array.isArray(searchUsers)).toBe(true);
    expect(searchUsers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          email: travelerSearchTarget.email,
          name: travelerSearchTarget.name,
        }),
      ]),
    );
    expect(
      searchUsers.every((user) =>
        `${user.name ?? ''} ${user.email}`.toLowerCase().includes('bruce'),
      ),
    ).toBe(true);

    const agencyFilterResponse = await request(app.getHttpServer())
      .get(api('/users'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .query({ role: 'AGENCY' })
      .expect(200);

    const agencyUsers = agencyFilterResponse.body as UserProfileDto[];
    expect(Array.isArray(agencyUsers)).toBe(true);
    expect(agencyUsers.length).toBeGreaterThanOrEqual(1);
    expect(agencyUsers.every((user) => user.role === 'AGENCY')).toBe(true);

    const combinedFilterResponse = await request(app.getHttpServer())
      .get(api('/users'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .query({ role: 'AGENCY', search: 'vip' })
      .expect(200);

    const combinedUsers = combinedFilterResponse.body as UserProfileDto[];
    expect(combinedUsers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: agencySearchTarget.email, role: 'AGENCY' }),
      ]),
    );
    expect(combinedUsers.every((user) => user.role === 'AGENCY')).toBe(true);

    const analyticsOverview: AnalyticsOverviewDto = {
      range: {
        from: '2024-05-01T00:00:00.000Z',
        to: '2024-05-14T23:59:59.999Z',
      },
      bookingTotals: {
        total: 42,
        active: 10,
        confirmed: 28,
        cancelled: 4,
      },
      channelBreakdown: [
        { channel: BookingChannel.TRAVELER_PORTAL, count: 30 },
        { channel: BookingChannel.AGENCY_PORTAL, count: 12 },
      ],
      bookingTrend: [
        { date: '2024-05-12', total: 5, confirmed: 3, cancelled: 1 },
        { date: '2024-05-13', total: 6, confirmed: 4, cancelled: 1 },
        { date: '2024-05-14', total: 7, confirmed: 5, cancelled: 0 },
      ],
      revenueTotals: [{ currency: 'USD', amount: 15250.75 }],
      revenueTrend: [
        { date: '2024-05-13', currency: 'USD', amount: 5200.5 },
        { date: '2024-05-14', currency: 'USD', amount: 7830.25 },
      ],
    };

    mockAnalyticsService.setOverview(analyticsOverview);

    const operationsSnapshot: AnalyticsOperationsSnapshotDto = {
      bookingQueue: {
        pendingPayment: 11,
        paymentSubmitted: 7,
        adminReview: 5,
        offlineFollowup: 3,
      },
      documentsQueue: {
        missing: 4,
        awaitingReview: 6,
      },
      invoicingQueue: {
        draft: 8,
        awaitingPayment: 2,
      },
      paymentsQueue: {
        pending: 9,
        failed: 1,
      },
      generatedAt: '2024-05-14T16:30:00.000Z',
    };

    mockAnalyticsService.setOperationsSnapshot(operationsSnapshot);

    const performanceSnapshot: AnalyticsPerformanceDto = {
      from: '2024-04-15T00:00:00.000Z',
      to: '2024-05-14T23:59:59.999Z',
      bookings: {
        total: 120,
        confirmed: 96,
        cancelled: 12,
        confirmedRate: 80,
      },
      payments: {
        success: 88,
        failed: 6,
        pending: 9,
        successRate: 93.62,
      },
      topRoutes: [
        { origin: 'Cairo', destination: 'Dubai', bookings: 32 },
        { origin: 'Cairo', destination: 'Riyadh', bookings: 21 },
      ],
      averageConfirmationHours: 18.5,
    };

    mockAnalyticsService.setPerformance(performanceSnapshot);

    const agencyPerformance: AnalyticsAgencyPerformanceDto = {
      from: '2024-04-15T00:00:00.000Z',
      to: '2024-05-14T23:59:59.999Z',
      agencies: [
        {
          agencyId: 'agency-1',
          agencyName: 'Sky Travel',
          bookingCount: 25,
          confirmedCount: 20,
          cancelledCount: 3,
          confirmationRate: 80,
          totalRevenue: 18250.5,
        },
        {
          agencyId: 'agency-2',
          agencyName: 'Desert Wings',
          bookingCount: 16,
          confirmedCount: 14,
          cancelledCount: 1,
          confirmationRate: 87.5,
          totalRevenue: 10999.99,
        },
      ],
    };

    mockAnalyticsService.setAgencyPerformance(agencyPerformance);

    const forecastSnapshot: AnalyticsForecastDto = {
      from: '2024-04-15T00:00:00.000Z',
      to: '2024-05-14T23:59:59.999Z',
      generatedAt: '2024-05-14T23:59:59.999Z',
      history: [
        { date: '2024-05-12', bookings: 6, revenue: 5200.5 },
        { date: '2024-05-13', bookings: 7, revenue: 5830.25 },
        { date: '2024-05-14', bookings: 8, revenue: 6120.75 },
      ],
      forecast: [
        { date: '2024-05-15', bookings: 7, revenue: 5717.17 },
        { date: '2024-05-16', bookings: 7, revenue: 5717.17 },
        { date: '2024-05-17', bookings: 7, revenue: 5717.17 },
      ],
    };

    mockAnalyticsService.setForecast(forecastSnapshot);

    await request(app.getHttpServer())
      .get(api('/analytics/overview'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(403);

    const analyticsResponse = await request(app.getHttpServer())
      .get(api('/analytics/overview'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .query({ days: 14 })
      .expect(200);

    const expectedOverview = JSON.parse(JSON.stringify(analyticsOverview));
    expect(analyticsResponse.body).toEqual(expectedOverview);
    expect(mockAnalyticsService.getLastRequestedDays()).toBe(14);

    await request(app.getHttpServer())
      .get(api('/analytics/operations'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(403);

    const operationsResponse = await request(app.getHttpServer())
      .get(api('/analytics/operations'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .expect(200);

    expect(operationsResponse.body).toEqual(JSON.parse(JSON.stringify(operationsSnapshot)));

    await request(app.getHttpServer())
      .get(api('/analytics/performance'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(403);

    const performanceResponse = await request(app.getHttpServer())
      .get(api('/analytics/performance'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .query({ days: 45 })
      .expect(200);

    expect(performanceResponse.body).toEqual(JSON.parse(JSON.stringify(performanceSnapshot)));
    expect(mockAnalyticsService.getLastPerformanceDays()).toBe(45);

    await request(app.getHttpServer())
      .get(api('/analytics/agencies'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(403);

    const agencyPerformanceResponse = await request(app.getHttpServer())
      .get(api('/analytics/agencies'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .query({ days: 60 })
      .expect(200);

    expect(agencyPerformanceResponse.body).toEqual(JSON.parse(JSON.stringify(agencyPerformance)));
    expect(mockAnalyticsService.getLastAgencyPerformanceDays()).toBe(60);

    await request(app.getHttpServer())
      .get(api('/analytics/forecast'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(403);

    const forecastResponse = await request(app.getHttpServer())
      .get(api('/analytics/forecast'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .query({ windowDays: 45, forecastDays: 10 })
      .expect(200);

    expect(forecastResponse.body).toEqual(JSON.parse(JSON.stringify(forecastSnapshot)));
    expect(mockAnalyticsService.getLastForecastWindowDays()).toBe(45);
    expect(mockAnalyticsService.getLastForecastDays()).toBe(10);

    const expiryTripPayload = {
      ...tripBase,
      flightNumber: 'SK999',
      totalSeats: 1,
      seats: [
        {
          seatNumber: '10A',
          seatClass: SeatClass.BUSINESS,
          position: SeatPosition.WINDOW,
          priceAdjustment: 0,
          seatPrice: 299.5,
        },
      ],
    };

    const expiryTripResponse = await request(app.getHttpServer())
      .post(api('/trips'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .send(expiryTripPayload)
      .expect(201);

    const expiryBookingResponse = await request(app.getHttpServer())
      .post(api('/bookings'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .send({
        tripId: expiryTripResponse.body.id,
        seatIds: [expiryTripResponse.body.seatMap[0].id],
        passengers: [
          {
            name: 'Test Traveler',
            passportNumberOrIdNumber: 'P1234567',
            type: 'ADULT',
          },
        ],
      })
      .expect(201);

    expect(expiryBookingResponse.body.status).toBe('PENDING_PAYMENT');

    const simulatedFuture = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const expiredCount = await bookingMaintenanceService.expireStaleBookings(simulatedFuture);
    expect(expiredCount).toBeGreaterThanOrEqual(1);

    const expiredBooking = await request(app.getHttpServer())
      .get(api(`/bookings/${expiryBookingResponse.body.id}`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(expiredBooking.body.status).toBe('CANCELLED');
    expect(
      mockEmailService.statusUpdates.some(
        (entry) =>
          entry.referenceCode === expiredBooking.body.referenceCode &&
          entry.status === BookingStatus.CANCELLED &&
          (entry.note ?? '').includes('automatically cancelled'),
      ),
    ).toBe(true);

    const createTripResponse = await request(app.getHttpServer())
      .post(api('/trips'))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .send(tripPayload)
      .expect(201);

    expect(createTripResponse.body.airlineName).toBe(tripPayload.airlineName);
    expect(createTripResponse.body.seatMap).toHaveLength(tripPayload.seats.length);
    expect(createTripResponse.body.seatMap[0].seatPrice).toBeCloseTo(399.99, 2);
    expect(createTripResponse.body.seatMap[1].effectivePrice).toBeCloseTo(359.99, 2);
    expect(createTripResponse.body.infantPrice).toBeCloseTo(tripPayload.infantPrice, 2);
  const createdReturnTripId = createTripResponse.body.returnTripId as string;
  expect(createdReturnTripId).toEqual(expect.any(String));

    await request(app.getHttpServer())
      .patch(api(`/trips/${createTripResponse.body.id}`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .send({ airlineName: 'Unauthorized Airline' })
      .expect(403);

    const updatedReturnDepartureAt = new Date(returnDepartureAt.getTime() + 24 * 60 * 60 * 1000);
    const updatedReturnArrivalAt = new Date(updatedReturnDepartureAt.getTime() + 3 * 60 * 60 * 1000);

    const updatePayload = {
      airlineName: 'SkyWays Updated',
      basePrice: 279.99,
      infantPrice: 45.99,
      totalSeats: 3,
      seats: [
        {
          seatNumber: '1A',
          seatClass: SeatClass.BUSINESS,
          position: SeatPosition.WINDOW,
          isAvailable: false,
          priceAdjustment: 0,
          seatPrice: 419.99,
        },
        {
          seatNumber: '1B',
          seatClass: SeatClass.BUSINESS,
          position: SeatPosition.AISLE,
          priceAdjustment: 25,
          seatPrice: 379.99,
        },
        {
          seatNumber: '2A',
          seatClass: SeatClass.BUSINESS,
          position: SeatPosition.WINDOW,
          priceAdjustment: 10,
          seatPrice: 349.99,
        },
      ],
      returnTrip: {
        departureDate: formatApiDate(updatedReturnDepartureAt),
        departureTime: formatApiTime(updatedReturnDepartureAt),
        arrivalDate: formatApiDate(updatedReturnArrivalAt),
        arrivalTime: formatApiTime(updatedReturnArrivalAt),
      },
    };

    const updateTripResponse = await request(app.getHttpServer())
      .patch(api(`/trips/${createTripResponse.body.id}`))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .send(updatePayload)
      .expect(200);

    expect(updateTripResponse.body.airlineName).toBe(updatePayload.airlineName);
    expect(updateTripResponse.body.totalSeats).toBe(updatePayload.totalSeats);
    expect(updateTripResponse.body.availableSeats).toBe(2);
    expect(updateTripResponse.body.seatMap).toHaveLength(updatePayload.seats.length);
    expect(updateTripResponse.body.seatMap[0].effectivePrice).toBeCloseTo(419.99, 2);
    expect(updateTripResponse.body.infantPrice).toBeCloseTo(updatePayload.infantPrice, 2);
    expect(updateTripResponse.body.returnTripId).toBe(createdReturnTripId);

    const returnTripResponse = await request(app.getHttpServer())
      .get(api(`/trips/${createdReturnTripId}`))
      .expect(200);

  expect(returnTripResponse.body.direction).toBe(TripDirection.RETURN);
  expect(returnTripResponse.body.origin).toBe(tripPayload.destination);
  expect(returnTripResponse.body.destination).toBe(tripPayload.origin);
  expect(returnTripResponse.body.returnTripId).toBe(createTripResponse.body.id);
  expect(returnTripResponse.body.seatMap).toHaveLength(updatePayload.seats.length);
    const expectedReturnDepartureIso = new Date(
      `${formatApiDate(updatedReturnDepartureAt)}T${formatApiTime(updatedReturnDepartureAt)}:00.000Z`,
    ).toISOString();
    const expectedReturnArrivalIso = new Date(
      `${formatApiDate(updatedReturnArrivalAt)}T${formatApiTime(updatedReturnArrivalAt)}:00.000Z`,
    ).toISOString();

    expect(new Date(returnTripResponse.body.departureTime).toISOString()).toBe(
      expectedReturnDepartureIso,
    );
    expect(new Date(returnTripResponse.body.arrivalTime).toISOString()).toBe(
      expectedReturnArrivalIso,
    );

    const departureStart = new Date(departureAt.getTime() - 60 * 60 * 1000).toISOString();
    const departureEnd = new Date(departureAt.getTime() + 60 * 60 * 1000).toISOString();

    const tripsResponse = await request(app.getHttpServer())
      .get(api('/trips'))
      .query({
        from: 'Cairo',
        to: 'Dubai',
        departureFrom: departureStart,
        departureTo: departureEnd,
        minPrice: 200,
        maxPrice: 300,
        minAvailableSeats: 1,
      })
      .expect(200);
    expect(Array.isArray(tripsResponse.body)).toBe(true);
    expect(tripsResponse.body.length).toBeGreaterThanOrEqual(1);
    const listedTrip = tripsResponse.body.find(
      (trip: TripResponseDto) => trip.id === createTripResponse.body.id,
    );
    expect(listedTrip).toBeDefined();
    expect(listedTrip.airlineName).toBe(updatePayload.airlineName);
    expect(listedTrip.totalSeats).toBe(updatePayload.totalSeats);
    expect(listedTrip?.infantPrice).toBeCloseTo(updatePayload.infantPrice, 2);

    const tripDetailResponse = await request(app.getHttpServer())
      .get(api(`/trips/${createTripResponse.body.id}`))
      .expect(200);

    expect(tripDetailResponse.body.destination).toBe(tripPayload.destination);
    expect(tripDetailResponse.body.airlineName).toBe(updatePayload.airlineName);
    expect(tripDetailResponse.body.totalSeats).toBe(updatePayload.totalSeats);
    expect(tripDetailResponse.body.availableSeats).toBe(2);
    expect(tripDetailResponse.body.infantPrice).toBeCloseTo(updatePayload.infantPrice, 2);

    const targetSeat = updateTripResponse.body.seatMap[1];

    const bookingCreation = await request(app.getHttpServer())
      .post(api('/bookings'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .send({
        tripId: updateTripResponse.body.id,
        seatIds: [targetSeat.id],
        passengers: [
          {
            name: 'Bruce Traveler',
            passportNumberOrIdNumber: 'BT123456',
            type: 'ADULT',
          },
        ],
      })
      .expect(201);

    expect(bookingCreation.body.status).toBe('PENDING_PAYMENT');
    expect(bookingCreation.body.seatCount).toBe(1);
    expect(bookingCreation.body.totalAmount).toBeCloseTo(targetSeat.effectivePrice, 2);
    expect(Array.isArray(bookingCreation.body.statusHistory)).toBe(true);
    expect(bookingCreation.body.statusHistory).toHaveLength(1);
    expect(bookingCreation.body.statusHistory[0].status).toBe('PENDING_PAYMENT');
    expect(bookingCreation.body.statusHistory[0].trigger).toBe('USER');
    expect(bookingCreation.body.statusHistory[0].actor).toMatchObject({
      id: bookingCreation.body.userId,
      email,
      role: 'USER',
    });
    expect(typeof bookingCreation.body.statusHistory[0].actor?.name).toBe('string');

    const uploadResponse = await request(app.getHttpServer())
      .post(api(`/bookings/${bookingCreation.body.id}/documents`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .field('type', 'PASSPORT')
      .field('description', 'Primary traveler passport')
      .attach('file', Buffer.from('sample-pdf'), {
        filename: 'passport.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    expect(uploadResponse.body.type).toBe('PASSPORT');
    expect(uploadResponse.body.originalFilename).toBe('passport.pdf');

    const documentListResponse = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/documents`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(documentListResponse.body).toHaveLength(1);
    const uploadedDocumentId = documentListResponse.body[0].id as string;

    const documentDetailResponse = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/documents/${uploadedDocumentId}`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(documentDetailResponse.body.id).toBe(uploadedDocumentId);
    expect(documentDetailResponse.body.description).toContain('passport');

    const downloadResponse = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/documents/${uploadedDocumentId}/download`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .buffer()
      .parse((res, cb) => {
        const data: Buffer[] = [];
        res.on('data', (chunk) => data.push(Buffer.from(chunk)));
        res.on('end', () => cb(null, Buffer.concat(data)));
      })
      .expect(200);

    expect(downloadResponse.headers['content-type']).toBe('application/pdf');
    expect(downloadResponse.body.toString()).toBe('sample-pdf');

    await request(app.getHttpServer())
      .delete(api(`/bookings/${bookingCreation.body.id}/documents/${uploadedDocumentId}`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    const postDeleteList = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/documents`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(postDeleteList.body).toHaveLength(0);

    const invoiceCreation = await request(app.getHttpServer())
      .post(api(`/bookings/${bookingCreation.body.id}/invoices`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .send({
        notes: 'Please settle via Paymob within 7 days.',
        taxRate: 5,
      })
      .expect(201);

    const expectedTax = Number((targetSeat.effectivePrice * 0.05).toFixed(2));
    const expectedTotal = Number((targetSeat.effectivePrice * 1.05).toFixed(2));

    expect(invoiceCreation.body.invoiceNumber).toContain('INV-');
    expect(invoiceCreation.body.subtotal).toBeCloseTo(targetSeat.effectivePrice, 2);
    expect(invoiceCreation.body.tax).toBeCloseTo(expectedTax, 2);
    expect(invoiceCreation.body.total).toBeCloseTo(expectedTotal, 2);
    expect(invoiceCreation.body.status).toBe(InvoiceStatus.ISSUED);
    expect(Array.isArray(invoiceCreation.body.lineItems)).toBe(true);
    expect(invoiceCreation.body.lineItems).toHaveLength(1);

    const invoiceListResponse = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/invoices`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(Array.isArray(invoiceListResponse.body)).toBe(true);
    expect(invoiceListResponse.body).toHaveLength(1);

    const createdInvoiceId = invoiceListResponse.body[0].id as string;

    const invoiceDetailResponse = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/invoices/${createdInvoiceId}`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(invoiceDetailResponse.body.id).toBe(createdInvoiceId);
    expect(invoiceDetailResponse.body.lineItems[0].unitPrice).toBeCloseTo(
      targetSeat.effectivePrice,
      2,
    );
    expect(invoiceDetailResponse.body.notes).toContain('Paymob');

    const paymentIntentResponse = await request(app.getHttpServer())
      .post(api(`/bookings/${bookingCreation.body.id}/payments/intent`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .send({
        email: 'traveler@example.com',
        firstName: 'Primary',
        lastName: 'Traveler',
      } satisfies CreatePaymentIntentDto)
      .expect(201);

    expect(paymentIntentResponse.body.provider).toBe('PAYMOB');
    expect(paymentIntentResponse.body.status).toBe('PENDING');
    expect(paymentIntentResponse.body.redirectUrl).toContain('https://paymob.example');
    expect(paymentIntentResponse.body.paymentKey).toEqual(expect.any(String));

    const paymentListResponse = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/payments`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(Array.isArray(paymentListResponse.body)).toBe(true);
    expect(paymentListResponse.body).toHaveLength(1);
    expect(paymentListResponse.body[0].status).toBe('PENDING');

    const webhookPayload: PaymobWebhookDto = {
      type: 'TRANSACTION',
      obj: {
        id: 987654,
        amount_cents: String(Math.round(bookingCreation.body.totalAmount * 100)),
        created_at: new Date().toISOString(),
        currency: bookingCreation.body.currency,
        error_occured: false,
        has_parent_transaction: false,
        integration_id: 12345,
        is_3d_secure: false,
        is_auth: false,
        is_capture: false,
        is_refunded: false,
        is_standalone_payment: true,
        is_voided: false,
        pending: false,
        success: true,
        order: {
          id: 456789,
          merchant_order_id: bookingCreation.body.referenceCode,
        },
        owner: 'paymob',
        source_data: {
          pan: 'XXXX-XXXX-XXXX-4242',
          sub_type: 'MasterCard',
          type: 'card',
        },
      },
    };

    const webhookResponse = await request(app.getHttpServer())
      .post(api('/payments/paymob/webhook'))
      .set('hmac', 'mock-signature')
      .send(webhookPayload)
      .expect(200);

    expect(webhookResponse.body.received).toBe(true);
    expect(webhookResponse.body.status).toBe('SUCCESS');

    expect(mockEmailService.paymentConfirmations).toHaveLength(1);
    expect(mockEmailService.paymentConfirmations[0]).toMatchObject({
      to: email,
      referenceCode: bookingCreation.body.referenceCode,
      totalAmount: bookingCreation.body.totalAmount,
      currency: bookingCreation.body.currency,
      seatCount: bookingCreation.body.seatCount,
      origin: bookingCreation.body.trip.origin,
      destination: bookingCreation.body.trip.destination,
    });

    const bookingListResponse = await request(app.getHttpServer())
      .get(api('/bookings'))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(Array.isArray(bookingListResponse.body.data)).toBe(true);
    expect(bookingListResponse.body.meta.totalItems).toBeGreaterThanOrEqual(1);

    const bookingFromList = bookingListResponse.body.data.find(
      (booking: { id: string }) => booking.id === bookingCreation.body.id,
    );

    expect(bookingFromList).toBeDefined();
    expect(bookingFromList.status).toBe('PAYMENT_SUBMITTED');

    const bookingDetailAfterPayment = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(bookingDetailAfterPayment.body.status).toBe('PAYMENT_SUBMITTED');
    expect(Array.isArray(bookingDetailAfterPayment.body.statusHistory)).toBe(true);
    expect(bookingDetailAfterPayment.body.statusHistory).toHaveLength(2);
    expect(bookingDetailAfterPayment.body.statusHistory[1].status).toBe('PAYMENT_SUBMITTED');
    expect(bookingDetailAfterPayment.body.statusHistory[1].trigger).toBe('SYSTEM');
    expect(bookingDetailAfterPayment.body.statusHistory[0].actor?.email).toBe(email);
    expect(bookingDetailAfterPayment.body.statusHistory[1].actor).toBeNull();

    const statusHistoryResponse = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/status-history`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(statusHistoryResponse.body).toHaveLength(2);
    expect(statusHistoryResponse.body[1].note).toContain('Paymob');

    await request(app.getHttpServer())
      .patch(api(`/bookings/${bookingCreation.body.id}/cancel`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(400);

    const tripAfterPayment = await request(app.getHttpServer())
      .get(api(`/trips/${createTripResponse.body.id}`))
      .expect(200);

    expect(tripAfterPayment.body.availableSeats).toBe(1);
    const reservedSeat = tripAfterPayment.body.seatMap.find(
      (seat: { id: string }) => seat.id === targetSeat.id,
    );
    expect(reservedSeat?.isAvailable).toBe(false);

    await request(app.getHttpServer())
      .patch(api(`/bookings/${bookingCreation.body.id}/status`))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .send({ status: BookingStatus.ADMIN_REVIEW })
      .expect(400);

    const adminReviewUpdate = await request(app.getHttpServer())
      .patch(api(`/bookings/${bookingCreation.body.id}/status`))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .send({ status: BookingStatus.ADMIN_REVIEW, note: 'Documents pending manual review.' })
      .expect(200);

    expect(adminReviewUpdate.body.status).toBe('ADMIN_REVIEW');
    expect(adminReviewUpdate.body.statusHistory).toHaveLength(3);
    expect(adminReviewUpdate.body.statusHistory[2].trigger).toBe('ADMIN');
    expect(adminReviewUpdate.body.statusHistory[2].note).toContain('manual review');
    expect(adminReviewUpdate.body.statusHistory[2].actor).toMatchObject({
      email: superAdminEmail,
      role: 'SUPERADMIN',
    });
    const adminReviewEmails = mockEmailService.statusUpdates.filter(
      (email: { referenceCode: string }) =>
        email.referenceCode === bookingCreation.body.referenceCode,
    );

    expect(adminReviewEmails).toHaveLength(1);
    expect(adminReviewEmails[0]).toMatchObject({
      referenceCode: bookingCreation.body.referenceCode,
      status: BookingStatus.ADMIN_REVIEW,
    });

    const confirmationUpdate = await request(app.getHttpServer())
      .patch(api(`/bookings/${bookingCreation.body.id}/status`))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .send({
        status: BookingStatus.CONFIRMED,
        note: 'All documents approved and payment cleared.',
      })
      .expect(200);

    expect(confirmationUpdate.body.status).toBe('CONFIRMED');
    expect(confirmationUpdate.body.statusHistory).toHaveLength(4);
    expect(confirmationUpdate.body.statusHistory[3].status).toBe('CONFIRMED');
    expect(confirmationUpdate.body.statusHistory[3].actor).toMatchObject({
      email: superAdminEmail,
      role: 'SUPERADMIN',
    });
    const confirmationEmails = mockEmailService.statusUpdates.filter(
      (email: { referenceCode: string }) =>
        email.referenceCode === bookingCreation.body.referenceCode,
    );

    expect(confirmationEmails).toHaveLength(2);
    expect(confirmationEmails[confirmationEmails.length - 1]).toMatchObject({
      referenceCode: bookingCreation.body.referenceCode,
      status: BookingStatus.CONFIRMED,
    });

    const historyAfterAdmin = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}/status-history`))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .expect(200);

    expect(historyAfterAdmin.body).toHaveLength(4);
    expect(historyAfterAdmin.body[3].trigger).toBe('ADMIN');
    expect(historyAfterAdmin.body[3].actor?.email).toBe(superAdminEmail);

    const bookingDetailAfterConfirmation = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}`))
      .set('Authorization', `Bearer ${userAccessToken}`)
      .expect(200);

    expect(bookingDetailAfterConfirmation.body.status).toBe('CONFIRMED');
    expect(bookingDetailAfterConfirmation.body.statusHistory).toHaveLength(4);

    const bookingDetailForAdmin = await request(app.getHttpServer())
      .get(api(`/bookings/${bookingCreation.body.id}`))
      .set('Authorization', `Bearer ${superAdminAccessToken}`)
      .expect(200);

    expect(bookingDetailForAdmin.body.latestSupervisorNote).toMatchObject({
      note: expect.stringContaining('approved'),
    });

    const tripAfterConfirmation = await request(app.getHttpServer())
      .get(api(`/trips/${createTripResponse.body.id}`))
      .expect(200);

    expect(tripAfterConfirmation.body.availableSeats).toBe(1);
    const confirmedSeat = tripAfterConfirmation.body.seatMap.find(
      (seat: { id: string }) => seat.id === targetSeat.id,
    );
    expect(confirmedSeat?.isAvailable).toBe(false);
  });

  it('prevents agency cancellations after confirmation and raises operations alert for offline bookings', async () => {
    const superAdminEmail = 'ops-admin@example.com';
    const superAdminPassword = 'Sup3rAgencyP@ss';
    const hashedSuperAdminPassword = await bcrypt.hash(superAdminPassword, 10);
    await mockUsersService.create({
      email: superAdminEmail,
      name: 'Operations Admin',
      password: hashedSuperAdminPassword,
      role: Role.SUPERADMIN,
    });

    const superAdminLogin = await request(app.getHttpServer())
      .post(api('/auth/login?role=SUPERADMIN'))
      .send({ email: superAdminEmail, password: superAdminPassword })
      .expect(200);

    const superAdminToken = superAdminLogin.body.accessToken as string;

    const departureAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const arrivalAt = new Date(Date.now() + 6 * 60 * 60 * 1000);
    const tripPayload = {
      airlineName: 'Nile Air',
      flightNumber: 'NA401',
      direction: TripDirection.OUTBOUND,
      origin: 'Cairo',
      destination: 'Jeddah',
      departureDate: formatApiDate(departureAt),
      departureTime: formatApiTime(departureAt),
      arrivalDate: formatApiDate(arrivalAt),
      arrivalTime: formatApiTime(arrivalAt),
      basePrice: 180.5,
      infantPrice: 25.75,
      currency: 'USD',
      totalSeats: 1,
      seats: [
        {
          seatNumber: '2C',
          seatClass: SeatClass.ECONOMY,
          position: SeatPosition.AISLE,
          seatPrice: 210.75,
          priceAdjustment: 0,
        },
      ],
    };

    const createdTrip = await request(app.getHttpServer())
      .post(api('/trips'))
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send(tripPayload)
      .expect(201);

    const agencyPayload = {
      name: 'Sunrise Travel',
      email: 'agency.ops@example.com',
      password: 'Ag3ncy!Pass',
    };

    expect(createdTrip.body.infantPrice).toBeCloseTo(tripPayload.infantPrice, 2);

    const createAgencyResponse = await request(app.getHttpServer())
      .post(api('/users/agencies'))
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send(agencyPayload)
      .expect(201);

    const agencyId = createAgencyResponse.body.id as string;

    expect(mockEmailService.verifications).toHaveLength(1);
    expect(mockEmailService.verifications[0]).toMatchObject({ to: agencyPayload.email });
    expect(mockEmailService.agencyOnboarding).toHaveLength(1);
    expect(mockEmailService.agencyOnboarding[0]).toMatchObject({
      to: agencyPayload.email,
      agencyName: agencyPayload.name,
      temporaryPassword: agencyPayload.password,
    });

    const onboardingLoginUrl = mockEmailService.agencyOnboarding[0].loginUrl;
    if (process.env.BOOKING_PORTAL_BASE_URL) {
      expect(onboardingLoginUrl).toBeTruthy();
    }

    const agencyLogin = await request(app.getHttpServer())
      .post(api('/auth/login?role=AGENCY'))
      .send({ email: agencyPayload.email, password: agencyPayload.password })
      .expect(200);

    expect(agencyLogin.body.expiresIn).toBe('24h');
    const agencyToken = agencyLogin.body.accessToken as string;
    const seatId = createdTrip.body.seatMap[0].id as string;

    const bookingPayload = {
      tripId: createdTrip.body.id,
      seatIds: [seatId],
      travelerName: 'Omar Khalid',
      travelerEmail: 'omar.khalid@example.com',
      travelerPhone: '+20100111222',
      offlineReference: 'REF-55221',
      agencyNotes: 'VIP traveler requires meet-and-greet.',
      passengers: [
        {
          name: 'Omar Khalid',
          passportNumberOrIdNumber: 'OK998877',
          type: 'ADULT',
        },
      ],
    };

    const agencyBooking = await request(app.getHttpServer())
      .post(api('/bookings'))
      .set('Authorization', `Bearer ${agencyToken}`)
      .send(bookingPayload)
      .expect(201);

    expect(agencyBooking.body.status).toBe('ADMIN_REVIEW');
    expect(mockEmailService.agencyAlerts).toHaveLength(1);
    expect(mockEmailService.agencyAlerts[0]).toMatchObject({
      agencyEmail: agencyPayload.email,
      bookingReference: agencyBooking.body.referenceCode,
      travelerEmail: bookingPayload.travelerEmail,
    });

    await request(app.getHttpServer())
      .patch(api(`/bookings/${agencyBooking.body.id}/status`))
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: BookingStatus.CONFIRMED, note: 'Reviewed and approved by operations.' })
      .expect(200);

    const cancelAttempt = await request(app.getHttpServer())
      .patch(api(`/bookings/${agencyBooking.body.id}/cancel`))
      .set('Authorization', `Bearer ${agencyToken}`)
      .expect(400);

    expect(cancelAttempt.body).toMatchObject({
      error: 'CANCELLATION_DENIED',
      reason: 'STATUS_CONFIRMED',
    });
    expect(cancelAttempt.body.message).toContain('already confirmed');
    expect(typeof cancelAttempt.body.timestamp).toBe('string');

    const agencyBookingAfter = await request(app.getHttpServer())
      .get(api(`/bookings/${agencyBooking.body.id}`))
      .set('Authorization', `Bearer ${agencyToken}`)
      .expect(200);

    expect(agencyBookingAfter.body.status).toBe('CONFIRMED');

    const superAdminAgencyReport = await request(app.getHttpServer())
      .get(api('/bookings/agency/report'))
      .set('Authorization', `Bearer ${superAdminToken}`)
      .query({ agencyId })
      .expect(200);

    expect(superAdminAgencyReport.body.summary.confirmedCount).toBeGreaterThanOrEqual(1);
    expect(superAdminAgencyReport.body.summary.totalBookings).toBeGreaterThanOrEqual(1);

    const reportBooking = superAdminAgencyReport.body.data.find(
      (row: { id: string }) => row.id === agencyBooking.body.id,
    );

    expect(reportBooking).toBeDefined();
    expect(reportBooking.latestSupervisorNote).toBeDefined();
    expect(reportBooking.latestSupervisorNote.note).toContain('Reviewed and approved');

    const agencySelfReport = await request(app.getHttpServer())
      .get(api('/bookings/agency/report'))
      .set('Authorization', `Bearer ${agencyToken}`)
      .expect(200);

    expect(agencySelfReport.body.summary.totalBookings).toBeGreaterThanOrEqual(1);
  });
});
