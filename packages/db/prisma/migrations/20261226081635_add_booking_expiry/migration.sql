-- Step 1: Add the column as nullable so existing bookings remain valid.
ALTER TABLE "Booking"
ADD COLUMN "expiresAt" TIMESTAMPTZ(3);

-- Step 2: Backfill expiry from the converted seat-hold group.
-- Match the group by booking owner, event and all booking seats.
UPDATE "Booking" AS b
SET "expiresAt" = COALESCE(
  (
    SELECT h."expiresAt"
    FROM "SeatHold" AS h
    INNER JOIN "BookingSeat" AS bs
      ON bs."bookingId" = b.id
      AND bs."seatId" = h."seatId"
      AND bs."eventId" = h."eventId"
    WHERE h."userId" = b."userId"
      AND h."eventId" = b."eventId"
      AND h."status" = 'CONVERTED'
    GROUP BY h."groupId", h."expiresAt"
    HAVING COUNT(DISTINCT h."seatId") = (
      SELECT COUNT(*)
      FROM "BookingSeat"
      WHERE "bookingId" = b.id
    )
    ORDER BY ABS(
      EXTRACT(EPOCH FROM (MIN(h."createdAt") - b."createdAt"))
    )
    LIMIT 1
  ),
  b."createdAt" + INTERVAL '8 minutes'
);

-- Step 3: Enforce the required expiry value.
ALTER TABLE "Booking"
ALTER COLUMN "expiresAt" SET NOT NULL;

-- Step 4: Index pending-booking expiry lookups.
CREATE INDEX "Booking_eventId_status_expiresAt_idx"
ON "Booking"("eventId", "status", "expiresAt");