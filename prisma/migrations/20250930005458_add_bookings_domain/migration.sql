DO $$
BEGIN
	IF to_regclass('public."Booking"') IS NOT NULL THEN
		ALTER TABLE "public"."Booking"
			ALTER COLUMN "id" DROP DEFAULT,
			ALTER COLUMN "updatedAt" DROP DEFAULT;
	END IF;

	IF to_regclass('public."BookingSeat"') IS NOT NULL THEN
		ALTER TABLE "public"."BookingSeat" ALTER COLUMN "id" DROP DEFAULT;
	END IF;

	IF to_regclass('public."PasswordResetToken"') IS NOT NULL THEN
		ALTER TABLE "public"."PasswordResetToken" ALTER COLUMN "id" DROP DEFAULT;
	END IF;

	IF to_regclass('public."Trip"') IS NOT NULL THEN
		ALTER TABLE "public"."Trip"
			ALTER COLUMN "id" DROP DEFAULT,
			ALTER COLUMN "updatedAt" DROP DEFAULT;
	END IF;

	IF to_regclass('public."TripSeat"') IS NOT NULL THEN
		ALTER TABLE "public"."TripSeat" ALTER COLUMN "id" DROP DEFAULT;
	END IF;
END $$;
