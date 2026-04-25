-- Normalize existing email casing
UPDATE "User"
SET "email" = LOWER("email");

-- Ensure case-insensitive uniqueness at the database level
DROP INDEX IF EXISTS "User_email_lower_idx";
CREATE UNIQUE INDEX "User_email_lower_idx" ON "User" (LOWER("email"));
