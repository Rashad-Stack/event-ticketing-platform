-- CreateEnum
CREATE TYPE "BookingSeatStatus" AS ENUM ('ACTIVE', 'REFUNDED');

-- DropIndex
DROP INDEX "BookingSeat_eventId_seatId_idx";

-- AlterTable
ALTER TABLE "BookingSeat" ADD COLUMN     "status" "BookingSeatStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateIndex
CREATE INDEX "BookingSeat_eventId_seatId_status_idx" ON "BookingSeat"("eventId", "seatId", "status");
