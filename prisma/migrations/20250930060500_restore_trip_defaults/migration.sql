ALTER TABLE "public"."PasswordResetToken" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();

ALTER TABLE "public"."Trip" ALTER COLUMN "id" SET DEFAULT gen_random_uuid(),
  ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "public"."TripSeat" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
