import {
  BookingChannel,
  BookingDocumentType,
  BookingStatus,
  BookingStatusTrigger,
  InvoiceStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  PrismaClient,
  Role,
  SeatClass,
  SeatPosition,
  Trip,
  TripDirection,
  TripSeat,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

interface SeedUsers {
  traveler: { id: string };
  agency: { id: string };
  supervisor: { id: string };
}

interface SeededTrip {
  outbound: Trip;
  returnTrip: Trip;
  seats: TripSeat[];
}

const seatLetters = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
const seatPositions: Record<(typeof seatLetters)[number], SeatPosition> = {
  A: SeatPosition.WINDOW,
  B: SeatPosition.MIDDLE,
  C: SeatPosition.AISLE,
  D: SeatPosition.AISLE,
  E: SeatPosition.MIDDLE,
  F: SeatPosition.WINDOW,
};

function buildSeatMap(basePrice: number) {
  const segments: Array<{
    seatClass: SeatClass;
    rows: number;
    startingRow?: number;
    basePrice: number;
    windowPremium?: number;
    aislePremium?: number;
    middleDiscount?: number;
    extraLegroomRows?: number[];
  }> = [
    {
      seatClass: SeatClass.BUSINESS,
      rows: 2,
      basePrice: basePrice + 280,
      windowPremium: 30,
      aislePremium: 15,
      extraLegroomRows: [1],
    },
    {
      seatClass: SeatClass.PREMIUM_ECONOMY,
      rows: 3,
      basePrice: basePrice + 90,
      windowPremium: 12,
      aislePremium: 8,
    },
    {
      seatClass: SeatClass.ECONOMY,
      rows: 5,
      basePrice,
      windowPremium: 6,
      aislePremium: 4,
      middleDiscount: -5,
    },
  ];

  let currentRow = 1;
  const seats: Prisma.TripSeatCreateWithoutTripInput[] = [];

  for (const segment of segments) {
    for (let i = 0; i < segment.rows; i += 1) {
      const rowNumber = currentRow;
      const isExtraLegroom = segment.extraLegroomRows?.includes(rowNumber) ?? false;

      for (const letter of seatLetters) {
        const position = seatPositions[letter];
        let seatPrice = segment.basePrice;

        if (position === SeatPosition.WINDOW && segment.windowPremium) {
          seatPrice += segment.windowPremium;
        }
        if (position === SeatPosition.AISLE && segment.aislePremium) {
          seatPrice += segment.aislePremium;
        }
        if (position === SeatPosition.MIDDLE && segment.middleDiscount) {
          seatPrice += segment.middleDiscount;
        }

        seats.push({
          seatNumber: `${rowNumber}${letter}`,
          seatClass: segment.seatClass,
          position,
          seatPrice,
          isAvailable: true,
          extraLegroom: isExtraLegroom,
          priceAdjustment: 0,
        });
      }

      currentRow += 1;
    }
  }

  return seats;
}

async function resetDomain(): Promise<void> {
  await prisma.bookingStatusHistory.deleteMany();
  await prisma.invoiceLineItem.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.bookingDocument.deleteMany();
  await prisma.bookingSeat.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.tripSeat.deleteMany();
  await prisma.trip.deleteMany();
}

async function seedUsers(): Promise<SeedUsers> {
  const password = await bcrypt.hash('ChangeMe123!', 12);
  const traveler = await prisma.user.upsert({
    where: { email: 'traveler.seed@example.com' },
    update: {
      name: 'Traveler Seed',
      role: Role.USER,
      emailVerifiedAt: new Date(),
    },
    create: {
      email: 'traveler.seed@example.com',
      password,
      name: 'Traveler Seed',
      role: Role.USER,
      emailVerifiedAt: new Date(),
    },
  });

  const agency = await prisma.user.upsert({
    where: { email: 'agency.seed@example.com' },
    update: {
      name: 'Agency Seed',
      role: Role.AGENCY,
      emailVerifiedAt: new Date(),
    },
    create: {
      email: 'agency.seed@example.com',
      password,
      name: 'Agency Seed',
      role: Role.AGENCY,
      emailVerifiedAt: new Date(),
    },
  });

  const supervisor = await prisma.user.upsert({
    where: { email: 'ops.supervisor.seed@example.com' },
    update: {
      name: 'Ops Supervisor Seed',
      role: Role.SUPERADMIN,
      emailVerifiedAt: new Date(),
    },
    create: {
      email: 'ops.supervisor.seed@example.com',
      password,
      name: 'Ops Supervisor Seed',
      role: Role.SUPERADMIN,
      emailVerifiedAt: new Date(),
    },
  });

  return { traveler, agency, supervisor };
}

async function seedRoundTrip(config: {
  airlineName: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departure: string;
  arrival: string;
  returnDeparture: string;
  returnArrival: string;
  basePrice: number;
  currency?: string;
  infantPrice?: number;
}): Promise<SeededTrip> {
  const currency = config.currency ?? 'USD';
  const seatMap = buildSeatMap(config.basePrice);
  const totalSeats = seatMap.length;
  const outboundInfantPrice = config.infantPrice ?? Number((config.basePrice * 0.15).toFixed(2));

  const outbound = await prisma.trip.create({
    data: {
      airlineName: config.airlineName,
      flightNumber: config.flightNumber,
      direction: TripDirection.OUTBOUND,
      origin: config.origin,
      destination: config.destination,
      departureTime: new Date(config.departure),
      arrivalTime: new Date(config.arrival),
      basePrice: new Prisma.Decimal(config.basePrice.toFixed(2)),
      infantPrice: new Prisma.Decimal(outboundInfantPrice.toFixed(2)),
      currency,
      totalSeats,
      availableSeats: totalSeats,
      seatMap: {
        create: seatMap,
      },
    },
  });

  const returnSeatMap = buildSeatMap(config.basePrice * 1.02);
  const returnInfantPrice = config.infantPrice
    ? Number((config.infantPrice * 1.02).toFixed(2))
    : Number((config.basePrice * 1.02 * 0.15).toFixed(2));
  const returnTrip = await prisma.trip.create({
    data: {
      airlineName: config.airlineName,
      flightNumber: `${config.flightNumber}-R`,
      direction: TripDirection.RETURN,
      origin: config.destination,
      destination: config.origin,
      departureTime: new Date(config.returnDeparture),
      arrivalTime: new Date(config.returnArrival),
      basePrice: new Prisma.Decimal((config.basePrice * 1.02).toFixed(2)),
      infantPrice: new Prisma.Decimal(returnInfantPrice.toFixed(2)),
      currency,
      totalSeats: returnSeatMap.length,
      availableSeats: returnSeatMap.length,
      returnTripId: outbound.id,
      seatMap: {
        create: returnSeatMap,
      },
    },
  });

  await prisma.trip.update({
    where: { id: outbound.id },
    data: { returnTripId: returnTrip.id },
  });

  const seats = await prisma.tripSeat.findMany({
    where: { tripId: outbound.id },
    orderBy: { seatNumber: 'asc' },
  });

  return { outbound, returnTrip, seats };
}

function calculateSeatTotal(
  seats: Array<TripSeat>,
  fallbackBasePrice: Prisma.Decimal,
): Prisma.Decimal {
  const total = seats.reduce((sum, seat) => {
    const seatPrice = seat.seatPrice
      ? parseFloat(seat.seatPrice.toString())
      : parseFloat(fallbackBasePrice.toString()) +
        parseFloat(seat.priceAdjustment?.toString() ?? '0');
    return sum + seatPrice;
  }, 0);

  return new Prisma.Decimal(total.toFixed(2));
}

async function seedBookings(
  trips: SeededTrip[],
  users: SeedUsers,
): Promise<void> {
  const [cairoDubai] = trips;
  const cairoDubaiSeats = cairoDubai.seats;

  const pendingSeats = cairoDubaiSeats.slice(0, 2);
  const pendingTotal = calculateSeatTotal(pendingSeats, cairoDubai.outbound.basePrice);

  const pendingBooking = await prisma.booking.create({
    data: {
      referenceCode: 'SEED-BK-001',
      userId: users.traveler.id,
      tripId: cairoDubai.outbound.id,
      status: BookingStatus.PENDING_PAYMENT,
      totalAmount: pendingTotal,
      currency: cairoDubai.outbound.currency,
      seatCount: pendingSeats.length,
      channel: BookingChannel.TRAVELER_PORTAL,
      travelerName: 'Layla Seed',
      travelerEmail: 'layla.seed@example.com',
      travelerPhone: '+20-100-555-0100',
      seats: {
        create: pendingSeats.map((seat) => ({
          tripSeatId: seat.id,
          seatNumber: seat.seatNumber,
          seatClass: seat.seatClass,
          position: seat.position,
          seatPrice: seat.seatPrice,
          effectivePrice: seat.seatPrice ?? cairoDubai.outbound.basePrice,
        })),
      },
      statusHistory: {
        create: {
          previousStatus: null,
          newStatus: BookingStatus.PENDING_PAYMENT,
          trigger: BookingStatusTrigger.USER,
          actorUserId: users.traveler.id,
          note: 'Booking seeded and awaiting payment onboarding.',
        },
      },
      payments: {
        create: {
          provider: PaymentProvider.PAYMOB,
          status: PaymentStatus.INITIATED,
          amount: pendingTotal,
          currency: cairoDubai.outbound.currency,
          providerOrderId: 'PM-SEED-ORDER-001',
          paymentKey: 'seed_payment_key_001',
        },
      },
    },
  });

  await prisma.trip.update({
    where: { id: cairoDubai.outbound.id },
    data: {
      availableSeats: { decrement: pendingSeats.length },
    },
  });

  await prisma.tripSeat.updateMany({
    where: { id: { in: pendingSeats.map((seat) => seat.id) } },
    data: { isAvailable: false },
  });

  const confirmedSeats = cairoDubaiSeats.slice(2, 6);
  const confirmedTotal = calculateSeatTotal(confirmedSeats, cairoDubai.outbound.basePrice);

  const confirmedBooking = await prisma.booking.create({
    data: {
      referenceCode: 'SEED-BK-002',
      userId: users.agency.id,
      tripId: cairoDubai.outbound.id,
      status: BookingStatus.CONFIRMED,
      totalAmount: confirmedTotal,
      currency: cairoDubai.outbound.currency,
      seatCount: confirmedSeats.length,
      channel: BookingChannel.AGENCY_PORTAL,
      travelerName: 'Seed Corp Delegation',
      travelerEmail: 'delegation@gaber-airplans.test',
      travelerPhone: '+971-55-555-2222',
      offlineReference: 'AGENCY-VCH-88421',
      seats: {
        create: confirmedSeats.map((seat) => ({
          tripSeatId: seat.id,
          seatNumber: seat.seatNumber,
          seatClass: seat.seatClass,
          position: seat.position,
          seatPrice: seat.seatPrice,
          effectivePrice: seat.seatPrice ?? cairoDubai.outbound.basePrice,
        })),
      },
      statusHistory: {
        create: [
          {
            previousStatus: null,
            newStatus: BookingStatus.PENDING_PAYMENT,
            trigger: BookingStatusTrigger.USER,
            actorUserId: users.agency.id,
            note: 'Agency captured booking for corporate traveler.',
          },
          {
            previousStatus: BookingStatus.PENDING_PAYMENT,
            newStatus: BookingStatus.PAYMENT_SUBMITTED,
            trigger: BookingStatusTrigger.SYSTEM,
            note: 'Paymob webhook processed successfully.',
          },
          {
            previousStatus: BookingStatus.PAYMENT_SUBMITTED,
            newStatus: BookingStatus.ADMIN_REVIEW,
            trigger: BookingStatusTrigger.ADMIN,
            actorUserId: users.supervisor.id,
            note: 'Operations reviewing offline receipt.',
          },
          {
            previousStatus: BookingStatus.ADMIN_REVIEW,
            newStatus: BookingStatus.CONFIRMED,
            trigger: BookingStatusTrigger.ADMIN,
            actorUserId: users.supervisor.id,
            note: 'Supervisor approved and confirmed booking.',
          },
        ],
      },
      payments: {
        create: {
          provider: PaymentProvider.PAYMOB,
          status: PaymentStatus.SUCCESS,
          amount: confirmedTotal,
          currency: cairoDubai.outbound.currency,
          providerOrderId: 'PM-SEED-ORDER-002',
          providerPaymentId: 'PM-SEED-PMT-002',
          paymentKey: 'seed_payment_key_002',
        },
      },
    },
  });

  await prisma.trip.update({
    where: { id: cairoDubai.outbound.id },
    data: {
      availableSeats: { decrement: confirmedSeats.length },
    },
  });

  await prisma.tripSeat.updateMany({
    where: { id: { in: confirmedSeats.map((seat) => seat.id) } },
    data: { isAvailable: false },
  });

  const subtotal = confirmedTotal;
  const tax = new Prisma.Decimal((parseFloat(subtotal.toString()) * 0.14).toFixed(2));
  const invoiceTotal = subtotal.add(tax);

  await prisma.invoice.create({
    data: {
      bookingId: confirmedBooking.id,
      invoiceNumber: 'INV-SEED-0001',
      subtotal,
      tax,
      total: invoiceTotal,
      currency: cairoDubai.outbound.currency,
      status: InvoiceStatus.PAID,
      notes: 'Seed invoice for confirmed corporate booking.',
      lineItems: {
        create: confirmedSeats.map((seat, index) => ({
          description: `Seat ${seat.seatNumber} (${seat.seatClass})`,
          quantity: 1,
          unitPrice: seat.seatPrice ?? cairoDubai.outbound.basePrice,
          total: seat.seatPrice ?? cairoDubai.outbound.basePrice,
        })),
      },
    },
  });

  await prisma.bookingDocument.create({
    data: {
      bookingId: confirmedBooking.id,
      type: BookingDocumentType.PASSPORT,
      originalFilename: 'passport.pdf',
      mimeType: 'application/pdf',
      size: 120_000,
      storageKey: `booking-documents/${confirmedBooking.id}/passport.pdf`,
      description: 'Seeded travel document for webhook/invoice testing.',
      uploadedByUserId: users.agency.id,
    },
  });

  await prisma.payment.create({
    data: {
      bookingId: pendingBooking.id,
      provider: PaymentProvider.PAYMOB,
      status: PaymentStatus.PENDING,
      amount: pendingTotal,
      currency: cairoDubai.outbound.currency,
      providerOrderId: 'PM-SEED-ORDER-001-PND',
      paymentKey: 'seed_payment_key_001_pending',
      redirectUrl: 'https://accept.paymobsolutions.com/api/acceptance/iframes/1234?payment_token=seed',
    },
  });
}

async function seed(): Promise<void> {
  console.info('🔄 Resetting domain data…');
  await resetDomain();

  console.info('👥 Seeding reference users…');
  const users = await seedUsers();

  console.info('🛫 Creating sample trips and seat maps…');
  const trips: SeededTrip[] = [];

  const cairoDubai = await seedRoundTrip({
    airlineName: 'Gaber Air',
    flightNumber: 'GA302',
    origin: 'Cairo',
    destination: 'Dubai',
    departure: '2025-10-10T08:15:00.000Z',
    arrival: '2025-10-10T12:05:00.000Z',
    returnDeparture: '2025-10-17T15:45:00.000Z',
    returnArrival: '2025-10-17T19:35:00.000Z',
    basePrice: 219.99,
  });
  trips.push(cairoDubai);

  const dubaiRiyadh = await seedRoundTrip({
    airlineName: 'Nile Skies',
    flightNumber: 'NS118',
    origin: 'Dubai',
    destination: 'Riyadh',
    departure: '2025-10-12T06:30:00.000Z',
    arrival: '2025-10-12T08:05:00.000Z',
    returnDeparture: '2025-10-19T19:15:00.000Z',
    returnArrival: '2025-10-19T20:50:00.000Z',
    basePrice: 189.49,
  });
  trips.push(dubaiRiyadh);

  const cairoIstanbul = await seedRoundTrip({
    airlineName: 'Sahara Express',
    flightNumber: 'SE440',
    origin: 'Cairo',
    destination: 'Istanbul',
    departure: '2025-11-01T09:45:00.000Z',
    arrival: '2025-11-01T12:35:00.000Z',
    returnDeparture: '2025-11-08T13:55:00.000Z',
    returnArrival: '2025-11-08T16:40:00.000Z',
    basePrice: 249.75,
  });
  trips.push(cairoIstanbul);

  console.info('🧾 Seeding bookings, payments, and invoices…');
  await seedBookings(trips, users);

  console.info('✅ Seed completed successfully.');
}

seed()
  .catch((error) => {
    console.error('❌ Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
