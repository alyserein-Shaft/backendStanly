-- Add offline payment tracking columns to bookings
ALTER TABLE "Booking"
  ADD COLUMN "offlinePaidAmount" DECIMAL(10,2),
  ADD COLUMN "offlineRemainingAmount" DECIMAL(10,2),
  ADD COLUMN "offlinePaymentMethod" TEXT;
