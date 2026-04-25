CREATE TYPE "TripDirection" AS ENUM ('OUTBOUND', 'RETURN');
CREATE TYPE "SeatClass" AS ENUM ('ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST');
CREATE TYPE "SeatPosition" AS ENUM ('WINDOW', 'MIDDLE', 'AISLE');

CREATE TABLE "Trip" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "airlineName" TEXT NOT NULL,
    "flightNumber" TEXT,
    "direction" "TripDirection" NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "departureTime" TIMESTAMP(3) NOT NULL,
    "arrivalTime" TIMESTAMP(3) NOT NULL,
    "basePrice" NUMERIC(10, 2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "totalSeats" INTEGER NOT NULL,
    "availableSeats" INTEGER NOT NULL,
    "returnTripId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Trip_returnTripId_fkey" FOREIGN KEY ("returnTripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "TripSeat" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "tripId" TEXT NOT NULL,
    "seatNumber" TEXT NOT NULL,
    "seatClass" "SeatClass" NOT NULL,
    "position" "SeatPosition" NOT NULL,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "extraLegroom" BOOLEAN NOT NULL DEFAULT false,
    "priceAdjustment" NUMERIC(10, 2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TripSeat_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TripSeat_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TripSeat_tripId_seatNumber_key" ON "TripSeat"("tripId", "seatNumber");
CREATE INDEX "TripSeat_tripId_idx" ON "TripSeat"("tripId");
