-- CreateTable
CREATE TABLE "SeatHoldRequest" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "seatIds" UUID[],
    "groupId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeatHoldRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SeatHoldRequest_eventId_expiresAt_idx" ON "SeatHoldRequest"("eventId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "SeatHoldRequest_userId_idempotencyKey_key" ON "SeatHoldRequest"("userId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "SeatHoldRequest" ADD CONSTRAINT "SeatHoldRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatHoldRequest" ADD CONSTRAINT "SeatHoldRequest_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
