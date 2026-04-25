import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, InvoiceStatus, BookingStatus, PassengerType, Role } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { GenerateInvoiceDto } from './dto/generate-invoice.dto';
import { InvoiceResponseDto } from './dto/invoice-response.dto';
import { InvoiceLineItemResponseDto } from './dto/invoice-line-item-response.dto';
import { SanitizedUser } from '../users/users.service';

@Injectable()
export class InvoicesService {
  private static readonly DEFAULT_PAYMENT_TERMS_DAYS = 7;

  constructor(private readonly prisma: PrismaService) {}

  async generateInvoice(
    user: SanitizedUser,
    bookingId: string,
    dto: GenerateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    const booking = await this.getBookingOrThrow(user, bookingId);

    if (booking.status === BookingStatus.CANCELLED) {
      throw new BadRequestException('Cancelled bookings cannot be invoiced.');
    }

    if (!booking.seats.length) {
      throw new BadRequestException('No seats were reserved for this booking.');
    }

    const existingInvoice = await this.prisma.invoice.findFirst({
      where: {
        bookingId: booking.id,
        status: { not: InvoiceStatus.VOID },
      },
    });

    if (existingInvoice) {
      throw new BadRequestException('An active invoice already exists for this booking.');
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
      dueDate = new Date(
        issueDate.getTime() + InvoicesService.DEFAULT_PAYMENT_TERMS_DAYS * 24 * 60 * 60 * 1000,
      );
    }

    const taxRate = dto.taxRate ?? 0;

    const seatSubtotal = booking.seats.reduce(
      (acc, seat) => acc.add(seat.effectivePrice),
      new Prisma.Decimal(0),
    );
    const infantSubtotal = booking.infantTotalAmount;
    const subtotalRounded = seatSubtotal.add(infantSubtotal).toDecimalPlaces(2);
    const tax = subtotalRounded.mul(new Prisma.Decimal(taxRate)).div(100).toDecimalPlaces(2);
    const total = subtotalRounded.add(tax).toDecimalPlaces(2);

    const passengerBySeat = new Map(
      booking.passengers
        .filter((passenger) => passenger.bookingSeatId)
        .map((passenger) => [passenger.bookingSeatId!, passenger]),
    );

    const seatLineItems = booking.seats.map((seat) => {
      const passenger = passengerBySeat.get(seat.id);
      const passengerLabel = passenger
        ? `${passenger.firstName} ${passenger.lastName}`.trim()
        : null;
      const description = passengerLabel
        ? `Seat ${seat.seatNumber} - ${passengerLabel}`
        : `Seat ${seat.seatNumber}`;
      const price = seat.effectivePrice.toDecimalPlaces(2);
      return {
        description,
        quantity: 1,
        unitPrice: price,
        total: price,
      };
    });

    const infantPassengers = booking.passengers.filter(
      (passenger) => passenger.type === PassengerType.INFANT,
    );

    const infantLineItems = infantPassengers.map((passenger, index) => {
      const label = `${passenger.firstName ?? ''} ${passenger.lastName ?? ''}`.trim();
      const description = label
        ? `Infant fare - ${label}`
        : `Infant fare #${index + 1}`;
      const unitPrice = booking.infantCount
        ? (booking.trip?.infantPrice ?? new Prisma.Decimal(0)).toDecimalPlaces(2)
        : new Prisma.Decimal(0);
      return {
        description,
        quantity: 1,
        unitPrice,
        total: unitPrice,
      };
    });

    const lineItems = [...seatLineItems, ...infantLineItems];

    const invoice = await this.prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          bookingId: booking.id,
          invoiceNumber: await this.generateInvoiceNumber(tx),
          issueDate,
          dueDate,
          subtotal: subtotalRounded,
          tax,
          total,
          currency: booking.currency,
          status: InvoiceStatus.ISSUED,
          notes: dto.notes,
          lineItems: {
            create: lineItems.map((item) => ({
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              total: item.total,
            })),
          },
        },
        include: {
          lineItems: true,
        },
      });

      return created;
    });

    return this.toResponseDto(invoice);
  }

  async listInvoices(user: SanitizedUser, bookingId: string): Promise<InvoiceResponseDto[]> {
    await this.getBookingOrThrow(user, bookingId);

    const invoices = await this.prisma.invoice.findMany({
      where: { bookingId },
      include: { lineItems: true },
      orderBy: { createdAt: 'desc' },
    });

    return invoices.map((invoice) => this.toResponseDto(invoice));
  }

  async getInvoice(
    user: SanitizedUser,
    bookingId: string,
    invoiceId: string,
  ): Promise<InvoiceResponseDto> {
    await this.getBookingOrThrow(user, bookingId);

    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, bookingId },
      include: { lineItems: true },
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found.');
    }

    return this.toResponseDto(invoice);
  }

  private async getBookingOrThrow(user: SanitizedUser, bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        seats: true,
        passengers: true,
        trip: {
          select: {
            infantPrice: true,
          },
        },
      },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found.');
    }

    if (user.role !== Role.SUPERADMIN && booking.userId !== user.id) {
      throw new ForbiddenException('You do not have access to this booking.');
    }

    return booking;
  }

  private toResponseDto(
    invoice: Prisma.InvoiceGetPayload<{ include: { lineItems: true } }>,
  ): InvoiceResponseDto {
    return {
      id: invoice.id,
      bookingId: invoice.bookingId,
      invoiceNumber: invoice.invoiceNumber,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      subtotal: Number(invoice.subtotal),
      tax: Number(invoice.tax),
      total: Number(invoice.total),
      currency: invoice.currency,
      status: invoice.status,
      notes: invoice.notes ?? null,
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
      lineItems: invoice.lineItems.map(
        (item): InvoiceLineItemResponseDto => ({
          id: item.id,
          description: item.description,
          quantity: item.quantity,
          unitPrice: Number(item.unitPrice),
          total: Number(item.total),
          createdAt: item.createdAt,
        }),
      ),
    };
  }

  private async generateInvoiceNumber(tx: Prisma.TransactionClient): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = `INV-${Date.now().toString(36).toUpperCase()}-${randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;

      const existing = await tx.invoice.findUnique({ where: { invoiceNumber: candidate } });
      if (!existing) {
        return candidate;
      }
    }

    throw new Error('Failed to generate a unique invoice number.');
  }
}
