import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BookingStatus } from '@prisma/client';
import nodemailer, { Transporter, SendMailOptions } from 'nodemailer';
import * as sgMail from '@sendgrid/mail';
import { Resend } from 'resend';
import { retryOperation } from '../common/utils/retry.util';
import { MetricsService } from '../monitoring/metrics.service';

type EmailProvider = 'smtp' | 'sendgrid' | 'resend' | 'fallback';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly fromAddress: string;
  private readonly bookingPortalBaseUrl?: string;
  private readonly operationsEmail: string;
  private readonly transporter?: Transporter;
  private readonly maxRetries: number;
  private readonly retryMinDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly emailProvider: EmailProvider;
  private readonly sendGridApiKey?: string;
  private readonly resend?: Resend;

  constructor(
    private readonly configService: ConfigService,
    private readonly metrics: MetricsService,
  ) {
    // Check for Resend first (priority for production)
    const resendApiKey = this.sanitizeConfig(this.configService.get<string>('RESEND_API_KEY'));

    if (resendApiKey) {
      // Initialize Resend
      this.resend = new Resend(resendApiKey);
      this.emailProvider = 'resend';

      const resendFrom =
        this.sanitizeConfig(this.configService.get<string>('RESEND_FROM_EMAIL')) ||
        'onboarding@resend.dev'; // Resend's default verified domain
      this.fromAddress = resendFrom;

      this.logger.log(`Resend email service initialized with from: ${this.fromAddress}`);
    } else {
      // Check for SendGrid as fallback
      const sendGridApiKey = this.sanitizeConfig(
        this.configService.get<string>('SENDGRID_API_KEY'),
      );

      if (sendGridApiKey) {
        // Initialize SendGrid
        this.sendGridApiKey = sendGridApiKey;
        sgMail.setApiKey(sendGridApiKey);
        this.emailProvider = 'sendgrid';

        const sendGridFrom = this.sanitizeConfig(
          this.configService.get<string>('SENDGRID_FROM_EMAIL'),
        );
        this.fromAddress =
          sendGridFrom ||
          this.sanitizeConfig(this.configService.get<string>('SUPPORT_EMAIL')) ||
          'no-reply@example.com';

        this.logger.log(`SendGrid email service initialized with from: ${this.fromAddress}`);
      } else {
        // Fallback to SMTP configuration with hardcoded Gmail settings
        const user = this.sanitizeConfig(this.configService.get<string>('SMTP_USER'));
        const pass = this.sanitizeConfig(this.configService.get<string>('SMTP_PASS'), {
          collapseWhitespace: true,
        });

        this.fromAddress =
          this.sanitizeConfig(this.configService.get<string>('SUPPORT_EMAIL')) ??
          'no-reply@example.com';

        const transporterAuth = user && pass ? { user, pass } : undefined;

        if (transporterAuth) {
          // Use hardcoded Gmail SMTP configuration
          this.transporter = nodemailer.createTransport({
            host: 'smtp.gmail.com',
            port: 587,
            secure: false,
            auth: transporterAuth,
            requireTLS: true,
            connectionTimeout: 30000,
            socketTimeout: 30000,
            greetingTimeout: 10000,
            tls: {
              rejectUnauthorized: true,
            },
          });

          this.emailProvider = 'smtp';
          this.logger.log('SMTP transporter initialized for Gmail (smtp.gmail.com:587).');
        } else {
          this.emailProvider = 'fallback';
          this.logger.warn(
            'SMTP_USER and SMTP_PASS not configured. Emails will be logged to the console instead of being sent.',
          );
        }
      }
    }

    this.bookingPortalBaseUrl = this.sanitizeConfig(
      this.configService.get<string>('BOOKING_PORTAL_BASE_URL'),
    );
    this.operationsEmail =
      this.sanitizeConfig(this.configService.get<string>('OPERATIONS_EMAIL')) ?? this.fromAddress;

    this.maxRetries = this.parseNumberConfig('EMAIL_MAX_RETRIES', 2, 0, 5);
    this.retryMinDelayMs = this.parseNumberConfig('EMAIL_RETRY_MIN_DELAY_MS', 250, 0, 30000);
    this.retryMaxDelayMs = Math.max(
      this.retryMinDelayMs,
      this.parseNumberConfig('EMAIL_RETRY_MAX_DELAY_MS', 2000, this.retryMinDelayMs, 60000),
    );
  }

  async sendPasswordResetEmail(to: string, resetLink: string, expiresAt: Date): Promise<void> {
    const subject = 'Password reset instructions';
    const expiresText = expiresAt.toLocaleString();
    const text = `You recently requested a password reset. Use the link below to set a new password.\n\n${resetLink}\n\nThis link expires on ${expiresText}. If you did not request this, you can ignore this message.`;
    const html = `<p>You recently requested a password reset. Click the button below to set a new password.</p><p><a href="${resetLink}" style="display:inline-block;padding:10px 16px;background-color:#2563eb;color:#ffffff;text-decoration:none;border-radius:4px;">Reset password</a></p><p>This link will expire on <strong>${expiresText}</strong>. If you did not request this change, you can safely ignore this email.</p>`;

    await this.dispatchEmail(
      'password_reset',
      {
        from: this.fromAddress,
        to,
        subject,
        text,
        html,
      },
      () => {
        this.logger.log(`Password reset link for ${to}: ${resetLink}`);
      },
    );
  }

  async sendEmailVerificationEmail(
    to: string,
    verificationLink: string,
    expiresAt: Date,
  ): Promise<void> {
    const subject = 'Verify your email address';
    const expiresText = expiresAt.toLocaleString();
    const text = `Welcome aboard! Please confirm your email address using the link below.\n\n${verificationLink}\n\nThis link expires on ${expiresText}. If you did not create an account, you can ignore this message.`;
    const html = `<p>Welcome aboard! Click the button below to confirm your email address and activate your account.</p><p><a href="${verificationLink}" style="display:inline-block;padding:10px 16px;background-color:#16a34a;color:#ffffff;text-decoration:none;border-radius:4px;">Verify email</a></p><p>This link will expire on <strong>${expiresText}</strong>. If you did not create an account, you can safely ignore this email.</p>`;

    await this.dispatchEmail(
      'email_verification',
      {
        from: this.fromAddress,
        to,
        subject,
        text,
        html,
      },
      () => {
        this.logger.log(`Email verification link for ${to}: ${verificationLink}`);
      },
    );
  }

  async sendAgencyAccountOnboardingEmail(details: {
    to: string;
    agencyName: string;
    temporaryPassword: string;
    verificationLink: string;
    loginUrl?: string | null;
  }): Promise<void> {
    const loginLink = details.loginUrl ?? this.buildPortalLink('login');
    const subject = 'Your agency account is ready';

    const textLines = [
      `Hi ${details.agencyName},`,
      'Your agency booking portal access has been provisioned by our support team.',
      '',
      `Email: ${details.to}`,
      `Temporary password: ${details.temporaryPassword}`,
      '',
      loginLink ? `Sign in: ${loginLink}` : 'Sign in via the agency portal we shared with you.',
      '',
      'Before signing in, please verify your email using the link below:',
      details.verificationLink,
      '',
      'If you did not expect this account, contact support immediately so we can secure it.',
    ];

    const htmlLoginCta = loginLink
      ? `<p><a href="${loginLink}" style="display:inline-block;padding:10px 16px;background-color:#2563eb;color:#ffffff;text-decoration:none;border-radius:4px;">Sign in to agency portal</a></p>`
      : '';

    const html = `
      <p>Hi ${details.agencyName},</p>
      <p>Your agency booking portal access has been provisioned by our support team. Use the credentials below to sign in, then update your password once you finish onboarding.</p>
      <ul>
        <li><strong>Email:</strong> ${details.to}</li>
        <li><strong>Temporary password:</strong> ${details.temporaryPassword}</li>
      </ul>
      ${htmlLoginCta}
      <p>Before your first sign-in, confirm ownership of this inbox using the verification link:</p>
      <p><a href="${details.verificationLink}">${details.verificationLink}</a></p>
      <p style="margin-top:16px;color:#6b7280;font-size:12px;">If you did not request this account, contact support immediately so we can secure it.</p>
    `;

    await this.dispatchEmail(
      'agency_onboarding',
      {
        from: this.fromAddress,
        to: details.to,
        subject,
        text: textLines.join('\n'),
        html,
      },
      () => {
        this.logger.log(
          `Agency onboarding email dispatched for ${details.to} (login link: ${loginLink ?? 'N/A'})`,
        );
      },
    );
  }

  async sendBookingStatusUpdateEmail(
    to: string,
    referenceCode: string,
    status: BookingStatus,
    note?: string | null,
  ): Promise<void> {
    const normalizedStatus = status.replace(/_/g, ' ');
    const statusLabel = normalizedStatus
      .toLowerCase()
      .replace(/\b\w/g, (char) => char.toUpperCase());
    const subject = `Booking ${referenceCode} status updated to ${statusLabel}`;
    const noteText = note ? `\n\nAdministrator note: ${note}` : '';
    const text = `Your booking ${referenceCode} has been updated to ${statusLabel}.${noteText}`;
    const htmlNote = note
      ? `<p style="margin-top:16px;"><strong>Administrator note:</strong><br/>${note.replace(
          /\n/g,
          '<br/>',
        )}</p>`
      : '';
    const html = `<p>Your booking <strong>${referenceCode}</strong> has been updated to <strong>${statusLabel}</strong>.</p>${htmlNote}`;

    await this.dispatchEmail(
      'booking_status_update',
      {
        from: this.fromAddress,
        to,
        subject,
        text,
        html,
      },
      () => {
        this.logger.log(
          `Booking status update for ${to}: ${referenceCode} -> ${status}${note ? ` (${note})` : ''}`,
        );
      },
    );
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
    const to = this.operationsEmail;
    const subject = `Agency booking ${details.bookingReference} captured for review`;
    const travelerLines: string[] = [];
    if (details.travelerName) {
      travelerLines.push(`Traveler: ${details.travelerName}`);
    }
    if (details.travelerEmail) {
      travelerLines.push(`Traveler email: ${details.travelerEmail}`);
    }
    if (details.travelerPhone) {
      travelerLines.push(`Traveler phone: ${details.travelerPhone}`);
    }

    const departure = details.trip.departureTime.toLocaleString();
    const arrival = details.trip.arrivalTime.toLocaleString();

    const agencyLine = `Captured by: ${details.agencyName ?? 'Unknown agency'} (${details.agencyEmail ?? 'no email provided'})`;
    const tripLine = `Trip: ${details.trip.airlineName} from ${details.trip.origin} to ${details.trip.destination}`;

    const text = [
      'An offline agency booking needs supervisor review.',
      agencyLine,
      tripLine,
      `Departure: ${departure}`,
      `Arrival: ${arrival}`,
      ...travelerLines,
      `Reference: ${details.bookingReference}`,
    ].join('\n');

    const htmlTraveler = travelerLines.map((line) => `<li>${line}</li>`).join('');

    const html = `
      <p>An agency captured a new offline booking that requires supervisor confirmation.</p>
      <p><strong>${details.bookingReference}</strong></p>
      <ul>
        <li>${agencyLine}</li>
        <li>${tripLine}</li>
        <li>Departure: ${departure}</li>
        <li>Arrival: ${arrival}</li>
        ${htmlTraveler}
      </ul>
    `;

    await this.dispatchEmail(
      'agency_booking_captured',
      {
        from: this.fromAddress,
        to,
        subject,
        text,
        html,
      },
      () => {
        this.logger.log(
          `Agency booking captured: ${details.bookingReference} by ${details.agencyEmail ?? 'agency'} -> notify ${to}`,
        );
      },
    );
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
    const subject = `Payment received for booking ${details.referenceCode}`;
    const departure = details.departureTime.toLocaleString();
    const arrival = details.arrivalTime.toLocaleString();
    const formattedAmount = `${details.totalAmount.toFixed(2)} ${details.currency}`;
  const bookingLink = this.buildBookingLink(details.referenceCode);

    const textLink = bookingLink
      ? `You can review your booking at: ${bookingLink}`
      : 'Log in to your account to review the booking details.';

    const text =
      `Thanks for completing your payment! Your booking ${details.referenceCode} is now marked as paid.` +
      `\n\nTrip: ${details.airlineName} from ${details.origin} to ${details.destination}` +
      `\nDeparture: ${departure}` +
      `\nArrival: ${arrival}` +
      `\nPassengers: ${details.seatCount}` +
      `\nAmount paid: ${formattedAmount}` +
      `\n\n${textLink}`;

    const htmlLink = bookingLink
      ? `<p style="margin-top:16px;"><a href="${bookingLink}" style="display:inline-block;padding:10px 16px;background-color:#2563eb;color:#ffffff;text-decoration:none;border-radius:4px;">View booking</a></p>`
      : '';

    const html = `
      <p>Thanks for completing your payment! Your booking <strong>${details.referenceCode}</strong> is now marked as paid.</p>
      <p>
        <strong>Trip:</strong> ${details.airlineName} from ${details.origin} to ${details.destination}<br/>
        <strong>Departure:</strong> ${departure}<br/>
        <strong>Arrival:</strong> ${arrival}<br/>
        <strong>Passengers:</strong> ${details.seatCount}<br/>
        <strong>Amount paid:</strong> ${formattedAmount}
      </p>
      ${htmlLink}
      <p style="margin-top:16px; color:#6b7280; font-size:12px;">Keep this reference code handy if you need help from our support team.</p>
    `;

    await this.dispatchEmail(
      'booking_payment_confirmation',
      {
        from: this.fromAddress,
        to: details.to,
        subject,
        text,
        html,
      },
      () => {
        this.logger.log(
          `Booking payment confirmation for ${details.to}: ${details.referenceCode} -> ${formattedAmount}`,
        );
        if (bookingLink) {
          this.logger.log(`Booking summary link: ${bookingLink}`);
        }
      },
    );
  }

  private buildBookingLink(referenceCode: string): string | null {
    return this.buildPortalLink(`bookings/${referenceCode}`);
  }

  private buildPortalLink(path: string): string | null {
    if (!this.bookingPortalBaseUrl) {
      return null;
    }

    const trimmedPath = path.replace(/^\/+/, '');

    try {
      const base = new URL(this.bookingPortalBaseUrl);
      base.pathname = `${base.pathname.replace(/\/$/, '')}/${trimmedPath}`;
      base.search = '';
      base.hash = '';
      return base.toString();
    } catch (error) {
      this.logger.warn(
        `Failed to construct portal link for ${path}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private parseNumberConfig(key: string, fallback: number, min?: number, max?: number): number {
    const rawValue = this.sanitizeConfig(this.configService.get<string>(key));
    const parsed = rawValue !== undefined ? Number(rawValue) : fallback;

    if (!Number.isFinite(parsed)) {
      return fallback;
    }

    let result = parsed;
    if (min !== undefined) {
      result = Math.max(min, result);
    }

    if (max !== undefined) {
      result = Math.min(max, result);
    }

    return result;
  }

  private parseBooleanConfig(key: string, fallback: boolean): boolean {
    const rawValue = this.sanitizeConfig(this.configService.get<string>(key));
    if (rawValue === undefined || rawValue === null) {
      return fallback;
    }

    switch (rawValue.toLowerCase()) {
      case '1':
      case 'true':
      case 't':
      case 'yes':
      case 'y':
      case 'on':
        return true;
      case '0':
      case 'false':
      case 'f':
      case 'no':
      case 'n':
      case 'off':
        return false;
      default:
        return fallback;
    }
  }

  private sanitizeConfig(
    value?: string | null,
    options: { collapseWhitespace?: boolean } = {},
  ): string | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }

    if (options.collapseWhitespace) {
      return trimmed.replace(/\s+/g, '');
    }

    return trimmed;
  }

  private async dispatchEmail(
    template: string,
    message: SendMailOptions,
    fallbackLogger: () => void,
  ): Promise<void> {
    // Resend provider
    if (this.emailProvider === 'resend' && this.resend) {
      try {
        const resendMessage = {
          from: typeof message.from === 'string' ? message.from : this.fromAddress,
          to: typeof message.to === 'string' ? message.to : message.to?.toString() || '',
          subject: message.subject || '',
          text: message.text as string,
          html: message.html as string,
        };

        await retryOperation(() => this.resend!.emails.send(resendMessage), {
          retries: this.maxRetries,
          minDelayMs: this.retryMinDelayMs,
          maxDelayMs: this.retryMaxDelayMs,
          onRetry: (attempt, error) => {
            this.logger.warn(
              `Retrying ${template} email via Resend (attempt ${attempt + 1}) due to: ${(error as Error).message}`,
            );
          },
        });

        this.metrics.recordEmailDispatch(template, 'sent');
        this.logger.log(`${template} email sent via Resend to ${resendMessage.to}`);
        return;
      } catch (error) {
        this.metrics.recordEmailDispatch(template, 'failed');
        this.logger.error(
          `Failed to send ${template} email via Resend to ${message.to ?? 'recipient'}.`,
          error as Error,
        );
        throw error;
      }
    }

    // SendGrid provider
    if (this.emailProvider === 'sendgrid') {
      try {
        const sendGridMessage = {
          to: typeof message.to === 'string' ? message.to : message.to?.toString() || '',
          from: typeof message.from === 'string' ? message.from : this.fromAddress,
          subject: message.subject || '',
          text: message.text as string,
          html: message.html as string,
        };

        await retryOperation(() => sgMail.send(sendGridMessage), {
          retries: this.maxRetries,
          minDelayMs: this.retryMinDelayMs,
          maxDelayMs: this.retryMaxDelayMs,
          onRetry: (attempt, error) => {
            this.logger.warn(
              `Retrying ${template} email via SendGrid (attempt ${attempt + 1}) due to: ${(error as Error).message}`,
            );
          },
        });

        this.metrics.recordEmailDispatch(template, 'sent');
        this.logger.log(`${template} email sent via SendGrid to ${sendGridMessage.to}`);
        return;
      } catch (error) {
        this.metrics.recordEmailDispatch(template, 'failed');
        this.logger.error(
          `Failed to send ${template} email via SendGrid to ${message.to ?? 'recipient'}.`,
          error as Error,
        );
        throw error;
      }
    }

    // SMTP provider
    if (this.emailProvider === 'smtp' && this.transporter) {
      try {
        await retryOperation(() => this.transporter!.sendMail(message), {
          retries: this.maxRetries,
          minDelayMs: this.retryMinDelayMs,
          maxDelayMs: this.retryMaxDelayMs,
          onRetry: (attempt, error) => {
            this.logger.warn(
              `Retrying ${template} email via SMTP (attempt ${attempt + 1}) due to: ${(error as Error).message}`,
            );
          },
        });
        this.metrics.recordEmailDispatch(template, 'sent');
        return;
      } catch (error) {
        this.metrics.recordEmailDispatch(template, 'failed');
        this.logger.error(
          `Failed to send ${template} email via SMTP to ${message.to ?? 'recipient'}.`,
          error as Error,
        );
        throw error;
      }
    }

    // Fallback to console logging
    fallbackLogger();
    this.metrics.recordEmailDispatch(template, 'fallback');
  }
}
