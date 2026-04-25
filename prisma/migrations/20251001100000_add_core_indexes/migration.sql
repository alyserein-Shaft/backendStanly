-- Add indexes and constraints to improve core lookup performance

-- Trip indexes
CREATE UNIQUE INDEX "Trip_flightNumber_departureTime_key" ON "Trip"("flightNumber", "departureTime");
CREATE INDEX "Trip_origin_destination_departureTime_idx" ON "Trip"("origin", "destination", "departureTime");
CREATE INDEX "Trip_direction_departureTime_idx" ON "Trip"("direction", "departureTime");

-- Booking indexes
CREATE INDEX "Booking_status_createdAt_idx" ON "Booking"("status", "createdAt");
CREATE INDEX "Booking_userId_createdAt_idx" ON "Booking"("userId", "createdAt");
CREATE INDEX "Booking_channel_createdAt_idx" ON "Booking"("channel", "createdAt");

-- Payment indexes
CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");

-- BookingStatusHistory indexes
CREATE INDEX "BookingStatusHistory_bookingId_createdAt_idx" ON "BookingStatusHistory"("bookingId", "createdAt");
