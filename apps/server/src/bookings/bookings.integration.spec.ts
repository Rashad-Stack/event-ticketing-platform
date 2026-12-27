
import prisma from "@event-ticketing-platform/db";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../database/prisma.service";
import { HoldsService } from "../holds/holds.service";
import { BookingsService } from "./bookings.service";

const bookingsService = new BookingsService(new PrismaService(prisma));
const holdsService = new HoldsService(new PrismaService(prisma), {
  publishSeatMapChanged: () => { },
} as never);

const fixtures: {
  eventId: string;
  venueId: string;
  sectionId: string;
  userIds: string[];
  seatIds: string[];
  bookingIds: string[];
  paymentIds: string[];
}[] = [];

async function createFixture(startsAt: Date, seatCount = 2) {
  const suffix = randomUUID();
  const organizerId = randomUUID();
  const customerId = randomUUID();
  const secondCustomerId = randomUUID();

  const venueId = randomUUID();
  const sectionId = randomUUID();
  const eventId = randomUUID();

  const seatIds = Array.from({ length: seatCount }, () => randomUUID());

  const fixture = {
    eventId,
    venueId,
    sectionId,
    userIds: [organizerId, customerId, secondCustomerId],
    seatIds,
    bookingIds: [] as string[],
    paymentIds: [] as string[],
  };

  fixtures.push(fixture);

  await prisma.user.createMany({
    data: [
      {
        id: organizerId,
        email: `cancel-organizer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Cancellation Test Organizer",
        role: "ORGANIZER",
      },
      {
        id: customerId,
        email: `cancel-customer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Cancellation Test Customer",
        role: "CUSTOMER",
      },
      {
        id: secondCustomerId,
        email: `cancel-customer-two-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Cancellation Test Customer Two",
        role: "CUSTOMER",
      },
    ],
  });

  await prisma.venue.create({
    data: { id: venueId, name: `Cancellation Venue ${suffix}` },
  });

  await prisma.venueSection.create({
    data: {
      id: sectionId,
      venueId,
      name: "Cancellation Section",
      code: "CAN",
    },
  });

  await prisma.event.create({
    data: {
      id: eventId,
      organizerId,
      venueId,
      name: `Cancellation Event ${suffix}`,
      status: "PUBLISHED",
      startsAt,
      endsAt: new Date(startsAt.getTime() + 3 * 60 * 60 * 1000),
      timezone: "Asia/Dhaka",
    },
  });

  await prisma.eventSectionPricing.create({
    data: {
      eventId,
      venueSectionId: sectionId,
      pricePoisha: 10000,
    },
  });

  await prisma.seat.createMany({
    data: seatIds.map((id, index) => ({
      id,
      venueSectionId: sectionId,
      row: "A",
      number: index + 1,
      label: `A-${index + 1}`,
    })),
  });

  return fixture;
}

async function createConfirmedBooking(
  fixture: (typeof fixtures)[number],
  options: { userId?: string; seatIds?: string[] } = {},
) {
  const bookingId = randomUUID();
  const paymentId = randomUUID();
  const seatIds = options.seatIds ?? fixture.seatIds;

  const booking = await prisma.booking.create({
    data: {
      id: bookingId,
      eventId: fixture.eventId,
      userId: options.userId ?? fixture.userIds[1]!,
      status: "CONFIRMED",
      idempotencyKey: `cancel-booking-${randomUUID()}`,
      subtotalPoisha: seatIds.length * 10000,
      discountPoisha: 0,
      feePoisha: 0,
      vatPoisha: 0,
      totalPoisha: seatIds.length * 10000,
      currency: "BDT",
      expiresAt: new Date(Date.now() + 8 * 60 * 1000),
      seats: {
        create: seatIds.map((seatId) => ({
          eventId: fixture.eventId,
          seatId,
          basePricePoisha: 10000,
          discountPoisha: 0,
          finalPricePoisha: 10000,
        })),
      },
    },
  });

  const payment = await prisma.payment.create({
    data: {
      id: paymentId,
      bookingId,
      provider: "FAKE_GATEWAY",
      providerRef: `FAKE-${paymentId}`,
      idempotencyKey: `cancel-payment-${paymentId}`,
      amountPoisha: seatIds.length * 10000,
      currency: "BDT",
      status: "SUCCEEDED",
    },
  });

  fixture.bookingIds.push(bookingId);
  fixture.paymentIds.push(paymentId);

  return { booking, payment };
}

async function cleanupFixture(fixture: (typeof fixtures)[number]) {
  await prisma.ticket.deleteMany({
    where: { eventId: fixture.eventId },
  });

  await prisma.refund.deleteMany({
    where: { bookingId: { in: fixture.bookingIds } },
  });

  await prisma.payment.deleteMany({
    where: { id: { in: fixture.paymentIds } },
  });

  await prisma.bookingSeat.deleteMany({
    where: { bookingId: { in: fixture.bookingIds } },
  });

  await prisma.booking.deleteMany({
    where: { id: { in: fixture.bookingIds } },
  });

  await prisma.seatHoldRequest.deleteMany({
    where: { eventId: fixture.eventId },
  });

  await prisma.seatHold.deleteMany({
    where: { eventId: fixture.eventId },
  });

  await prisma.eventSectionPricing.deleteMany({
    where: { eventId: fixture.eventId },
  });

  await prisma.seat.deleteMany({
    where: { venueSectionId: fixture.sectionId },
  });

  await prisma.event.deleteMany({
    where: { id: fixture.eventId },
  });

  await prisma.venueSection.deleteMany({
    where: { id: fixture.sectionId },
  });

  await prisma.venue.deleteMany({
    where: { id: fixture.venueId },
  });

  await prisma.user.deleteMany({
    where: { id: { in: fixture.userIds } },
  });
}

describe("BookingsService cancellation PostgreSQL integration", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    try {
      for (const fixture of fixtures) {
        await cleanupFixture(fixture);
      }
    } finally {
      await prisma.$disconnect();
    }
  }, 60_000);

  it("cancels selected seats and creates the correct 90% refund", async () => {
    const fixture = await createFixture(
      new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      2,
    );

    const { booking, payment } = await createConfirmedBooking(fixture);

    const cancelledSeatId = fixture.seatIds[0]!;
    const remainingSeatId = fixture.seatIds[1]!;

    const result = await bookingsService.cancelSeats(
      fixture.userIds[1]!,
      booking.id,
      [cancelledSeatId],
    );

    expect(result.totalRefundPoisha).toBe(9000);
    expect(result.status).toBe("PARTIALLY_REFUNDED");

    const [updatedBooking, updatedPayment, seats, refunds] =
      await Promise.all([
        prisma.booking.findUniqueOrThrow({ where: { id: booking.id } }),
        prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
        prisma.bookingSeat.findMany({ where: { bookingId: booking.id } }),
        prisma.refund.findMany({ where: { bookingId: booking.id } }),
      ]);

    expect(updatedBooking.status).toBe("PARTIALLY_REFUNDED");
    expect(updatedPayment.status).toBe("PARTIALLY_REFUNDED");

    expect(seats.find((seat) => seat.seatId === cancelledSeatId)?.status)
      .toBe("REFUNDED");

    expect(seats.find((seat) => seat.seatId === remainingSeatId)?.status)
      .toBe("ACTIVE");

    expect(refunds).toHaveLength(1);
    expect(refunds[0]?.amountPoisha).toBe(9000);
    expect(refunds[0]?.status).toBe("PENDING");

    const allocations = await prisma.refundAllocation.findMany({
      where: { refundId: refunds[0]!.id },
    });

    expect(allocations).toHaveLength(1);
    expect(allocations[0]?.bookingSeatId).toBe(
      seats.find((seat) => seat.seatId === cancelledSeatId)?.id,
    );
    expect(allocations[0]?.amountPoisha).toBe(9000);

    await expect(
      bookingsService.cancelSeats(
        fixture.userIds[1]!,
        booking.id,
        [cancelledSeatId],
      ),
    ).rejects.toThrow();

    expect(
      await prisma.refund.count({ where: { bookingId: booking.id } }),
    ).toBe(1);
  });

  it("cancels all seats without refund when the event is less than 24 hours away", async () => {
    const fixture = await createFixture(
      new Date(Date.now() + 60 * 60 * 1000),
      2,
    );

    const { booking, payment } = await createConfirmedBooking(fixture);

    const result = await bookingsService.cancelSeats(
      fixture.userIds[1]!,
      booking.id,
      fixture.seatIds,
    );

    expect(result.totalRefundPoisha).toBe(0);
    expect(result.status).toBe("CANCELLED");

    const [updatedBooking, updatedPayment, refunds, seats] =
      await Promise.all([
        prisma.booking.findUniqueOrThrow({ where: { id: booking.id } }),
        prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
        prisma.refund.findMany({ where: { bookingId: booking.id } }),
        prisma.bookingSeat.findMany({ where: { bookingId: booking.id } }),
      ]);

    expect(updatedBooking.status).toBe("CANCELLED");
    expect(updatedPayment.status).toBe("SUCCEEDED");
    expect(refunds).toHaveLength(0);
    expect(seats.every((seat) => seat.status === "REFUNDED")).toBe(true);


  });

  it("does not allow another customer to cancel someone else's booking", async () => {
    const fixture = await createFixture(
      new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    );

    const { booking } = await createConfirmedBooking(fixture);

    await expect(
      bookingsService.cancelSeats(
        fixture.userIds[2]!,
        booking.id,
        [fixture.seatIds[0]!],
      ),
    ).rejects.toThrow("Booking not found");

    expect(
      await prisma.refund.count({ where: { bookingId: booking.id } }),
    ).toBe(0);
  });
});

it("makes cancelled seats available for another customer to hold", async () => {
  const fixture = await createFixture(
    new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    3,
  );

  const { booking } = await createConfirmedBooking(fixture);

  const cancelledSeatId = fixture.seatIds[0]!;

  // Customer A cancels the first seat.
  const cancellation = await bookingsService.cancelSeats(
    fixture.userIds[1]!,
    booking.id,
    [cancelledSeatId],
  );

  expect(cancellation.totalRefundPoisha).toBe(9000);

  // Customer B immediately holds the same seat.
  const hold = await holdsService.createHold(
    fixture.userIds[2]!,
    fixture.eventId,
    [cancelledSeatId],
    `resale-${randomUUID()}`,
  );

  expect(hold.seatIds).toContain(cancelledSeatId);
  expect(hold.idempotent).toBe(false);


});
