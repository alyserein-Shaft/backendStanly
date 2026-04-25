-- AlterTable
ALTER TABLE "public"."User" ADD COLUMN     "phone" TEXT;

-- CreateIndex
CREATE INDEX "User_phone_idx" ON "public"."User"("phone");
