-- CreateEnum
CREATE TYPE "public"."PassengerType" AS ENUM ('ADULT', 'CHILD', 'INFANT');

-- AlterTable
ALTER TABLE "public"."Booking" ADD COLUMN     "infantCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "infantTotalAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "public"."BookingPassenger" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "bookingId" TEXT NOT NULL,
    "bookingSeatId" TEXT,
    "type" "public"."PassengerType" NOT NULL DEFAULT 'ADULT',
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "dateOfBirth" TIMESTAMP(3),
    "nationality" TEXT,
    "passportNumber" TEXT,
    "passportExpiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingPassenger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingPassenger_bookingId_idx" ON "public"."BookingPassenger"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingPassenger_bookingSeatId_key" ON "public"."BookingPassenger"("bookingSeatId");

-- AddForeignKey
ALTER TABLE "public"."BookingPassenger" ADD CONSTRAINT "BookingPassenger_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "public"."Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."BookingPassenger" ADD CONSTRAINT "BookingPassenger_bookingSeatId_fkey" FOREIGN KEY ("bookingSeatId") REFERENCES "public"."BookingSeat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
