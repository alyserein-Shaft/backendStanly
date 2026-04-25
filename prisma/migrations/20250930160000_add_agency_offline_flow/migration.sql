-- Add new agency role to the Role enum
ALTER TYPE "Role" ADD VALUE 'AGENCY';

-- Create booking channel enum to distinguish traveler vs agency originated bookings
CREATE TYPE "BookingChannel" AS ENUM ('TRAVELER_PORTAL', 'AGENCY_PORTAL');

-- Extend bookings table with offline booking metadata and channel tracking
ALTER TABLE "Booking"
    ADD COLUMN "channel" "BookingChannel" NOT NULL DEFAULT 'TRAVELER_PORTAL',
    ADD COLUMN "travelerName" TEXT,
    ADD COLUMN "travelerEmail" TEXT,
    ADD COLUMN "travelerPhone" TEXT,
    ADD COLUMN "offlineReference" TEXT,
    ADD COLUMN "agencyNotes" TEXT;
