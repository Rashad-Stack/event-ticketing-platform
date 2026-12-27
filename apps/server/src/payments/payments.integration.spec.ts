import prisma from "@event-ticketing-platform/db";
import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { PrismaService } from "../database/prisma.service";
import { OutboxWorker } from "../outbox/outbox.worker";
import { PaymentsService } from "./payments.service";

const paymentsService = new PaymentsService(new PrismaService(prisma));
const outboxWorker = new OutboxWorker(new PrismaService(prisma));

const fixtures: {
  eventId: string;
  venueId: string;
  sectionId: string;
  userIds: string[];
  seatIds: string[];
  bookingIds: string[];
  paymentIds: string[];
}[] = [];

async function createFixture(seatCount = 2) {
  const suffix = randomUUID();

  const organizerId = randomUUID();
  const customerId = randomUUID();
  const secondCustomerId = randomUUID();

  const venueId = randomUUID();
  const sectionId = randomUUID();
  const eventId = randomUUID();

  const seatIds = Array.from(
    { length: seatCount },
    () => randomUUID(),
  );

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
        email: `payment-organizer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Payment Test Organizer",
        role: "ORGANIZER",
      },
      {
        id: customerId,
        email: `payment-customer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Payment Test Customer",
        role: "CUSTOMER",
      },
      {
        id: secondCustomerId,
        email: `payment-customer-two-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Payment Test Customer Two",
        role: "CUSTOMER",
      },
    ],
  });

  await prisma.venue.create({
    data: {
      id: venueId,
      name: `Payment Test Venue ${suffix}`,
    },
  });

  await prisma.venueSection.create({
    data: {
      id: sectionId,
      venueId,
      name: "Payment Test Section",
      code: "PAY",
    },
  });

  await prisma.event.create({
    data: {
      id: eventId,
      organizerId,
      venueId,
      name: `Payment Test Event ${suffix}`,
      status: "PUBLISHED",
      startsAt: new Date("2027-02-01T12:00:00.000Z"),
      endsAt: new Date("2027-02-01T15:00:00.000Z"),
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

async function createBookingAndPayment(
  fixture: (typeof fixtures)[number],
  options: {
    userId?: string;
    seatIds?: string[];
    bookingStatus?: "PENDING_PAYMENT" | "EXPIRED" | "CONFIRMED";
    paymentStatus?: "INITIATED" | "FAILED" | "SUCCEEDED";
    expiresAt?: Date;
    providerRef?: string;
  } = {},
) {
  const bookingId = randomUUID();
  const paymentId = randomUUID();

  const userId = options.userId ?? fixture.userIds[1]!;
  const seatIds = options.seatIds ?? [fixture.seatIds[0]!];

  const booking = await prisma.booking.create({
    data: {
      id: bookingId,
      eventId: fixture.eventId,
      userId,
      status: options.bookingStatus ?? "PENDING_PAYMENT",
      idempotencyKey: `payment-booking-${randomUUID()}`,
      subtotalPoisha: 10000,
      discountPoisha: 0,
      feePoisha: 0,
      vatPoisha: 0,
      totalPoisha: 10000,
      currency: "BDT",
      expiresAt:
        options.expiresAt ??
        new Date(Date.now() + 8 * 60 * 1000),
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
    include: { seats: true },
  });

  const payment = await prisma.payment.create({
    data: {
      id: paymentId,
      bookingId,
      provider: "FAKE_GATEWAY",
      providerRef: options.providerRef ?? `FAKE-${paymentId}`,
      idempotencyKey: `payment-key-${paymentId}`,
      amountPoisha: 10000,
      currency: "BDT",
      status: options.paymentStatus ?? "INITIATED",
    },
  });

  fixture.bookingIds.push(booking.id);
  fixture.paymentIds.push(payment.id);

  return { booking, payment };
}

async function cleanupFixture(
  fixture: (typeof fixtures)[number],
) {
  await prisma.paymentWebhookEvent.deleteMany({
    where: {
      paymentId: { in: fixture.paymentIds },
    },
  });

  await prisma.outboxEvent.deleteMany({
    where: {
      aggregateId: { in: fixture.bookingIds },
    },
  });

  await prisma.ticket.deleteMany({
    where: {
      eventId: fixture.eventId,
    },
  });

  await prisma.refund.deleteMany({
    where: {
      bookingId: { in: fixture.bookingIds },
    },
  });

  await prisma.payment.deleteMany({
    where: {
      id: { in: fixture.paymentIds },
    },
  });

  await prisma.bookingSeat.deleteMany({
    where: {
      bookingId: { in: fixture.bookingIds },
    },
  });

  await prisma.booking.deleteMany({
    where: {
      id: { in: fixture.bookingIds },
    },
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
    where: {
      id: { in: fixture.userIds },
    },
  });
}

async function waitForTickets(
  prisma: PrismaService["client"],
  eventId: string,
  expectedCount: number,
  timeoutMs = 2_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const count = await prisma.ticket.count({ where: { eventId } });

    if (count >= expectedCount) return;

    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(
    `Expected ${expectedCount} tickets for event ${eventId} within ${timeoutMs}ms`,
  );
}

describe("PaymentsService PostgreSQL integration", () => {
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


  it("persists authenticated webhooks with unknown payment references", async () => {
    const eventId = `evt-unknown-${randomUUID()}`;

    const result = await paymentsService.processWebhook({
      event_id: eventId,
      type: "payment.succeeded",
      payment_ref: `UNKNOWN-${randomUUID()}`,
      amount: 100,
    });

    expect(result).toMatchObject({
      received: true,
      processed: false,
      reason: "Payment reference not found",
    });

    const savedEvent = await prisma.paymentWebhookEvent.findUnique({
      where: { providerEventId: eventId },
    });

    expect(savedEvent).not.toBeNull();
    expect(savedEvent?.paymentId).toBeNull();
    expect(savedEvent?.processedAt).not.toBeNull();
  });

  it("TC-16: concurrent successful webhooks create one durable ticket job and worker retries issue tickets exactly once", async () => {
    const fixture = await createFixture(2);
    const { booking, payment } = await createBookingAndPayment(
      fixture,
      { seatIds: fixture.seatIds },
    );

    const payload = {
      event_id: `evt-tc16-${randomUUID()}`,
      type: "payment.succeeded" as const,
      payment_ref: payment.providerRef!,
      amount: 100,
    };

    const results = await Promise.all([
      paymentsService.processWebhook(payload),
      paymentsService.processWebhook(payload),
      paymentsService.processWebhook(payload),
    ]);

    expect(results.every((result) => result.received)).toBe(true);

    const [updatedBooking, updatedPayment, webhookEvents, outboxEvents] =
      await Promise.all([
        prisma.booking.findUniqueOrThrow({
          where: { id: booking.id },
        }),
        prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
        }),
        prisma.paymentWebhookEvent.findMany({
          where: { providerEventId: payload.event_id },
        }),
        prisma.outboxEvent.findMany({
          where: {
            eventType: "BOOKING_PAYMENT_SUCCEEDED",
            aggregateId: booking.id,
          },
        }),
      ]);

    expect(updatedBooking.status).toBe("CONFIRMED");
    expect(updatedPayment.status).toBe("SUCCEEDED");
    expect(webhookEvents).toHaveLength(1);
    expect(outboxEvents).toHaveLength(1);

    // First execution issues the tickets.
    await outboxWorker.processPendingEvents();

    let tickets = await prisma.ticket.findMany({
      where: { eventId: fixture.eventId },
    });

    expect(tickets).toHaveLength(2);

    // Simulate another execution/retry.
    await outboxWorker.processPendingEvents();

    tickets = await prisma.ticket.findMany({
      where: { eventId: fixture.eventId },
    });

    expect(tickets).toHaveLength(2);
    expect(
      new Set(tickets.map((ticket) => ticket.bookingSeatId)).size,
    ).toBe(2);

    const processedEvent = await prisma.outboxEvent.findUniqueOrThrow({
      where: { id: outboxEvents[0]!.id },
    });

    expect(processedEvent.processedAt).not.toBeNull();
  }, 30_000);


  it("rejects reuse of a webhook event ID with a different payload", async () => {
    const eventId = `evt-reuse-${randomUUID()}`;

    const originalPayload = {
      event_id: eventId,
      type: "payment.succeeded" as const,
      payment_ref: `UNKNOWN-${randomUUID()}`,
      amount: 100,
    };

    const firstResult =
      await paymentsService.processWebhook(originalPayload);

    expect(firstResult).toMatchObject({
      received: true,
      processed: false,
      reason: "Payment reference not found",
    });

    await expect(
      paymentsService.processWebhook({
        ...originalPayload,
        amount: 200,
      }),
    ).rejects.toThrow(
      "Webhook event ID was already used with a different payload",
    );

    const savedEvent = await prisma.paymentWebhookEvent.findUnique({
      where: { providerEventId: eventId },
    });

    expect(savedEvent).not.toBeNull();
    expect(savedEvent?.payload).toMatchObject({
      amount: 100,
      payment_ref: originalPayload.payment_ref,
    });
  });


  it("C3: an unprocessed outbox event is recovered by a fresh worker instance", async () => {
    const fixture = await createFixture(2);
    const { booking, payment } = await createBookingAndPayment(
      fixture,
      { seatIds: fixture.seatIds },
    );

    await paymentsService.processWebhook({
      event_id: `evt-c3-${randomUUID()}`,
      type: "payment.succeeded",
      payment_ref: payment.providerRef!,
      amount: 100,
    });

    // Simulate the server stopping after the payment transaction commits,
    // before the background worker processes the outbox event.
    const [confirmedBooking, pendingEvent, ticketsBeforeRestart] =
      await Promise.all([
        prisma.booking.findUniqueOrThrow({
          where: { id: booking.id },
        }),
        prisma.outboxEvent.findFirstOrThrow({
          where: {
            eventType: "BOOKING_PAYMENT_SUCCEEDED",
            aggregateId: booking.id,
          },
        }),
        prisma.ticket.findMany({
          where: { eventId: fixture.eventId },
        }),
      ]);

    expect(confirmedBooking.status).toBe("CONFIRMED");
    expect(pendingEvent.processedAt).toBeNull();
    expect(ticketsBeforeRestart).toHaveLength(0);

    // A new worker instance simulates application restart.
    const restartedWorker = new OutboxWorker(
      new PrismaService(prisma),
    );

    await restartedWorker.processPendingEvents();

    const [recoveredTickets, recoveredEvent] = await Promise.all([
      prisma.ticket.findMany({
        where: { eventId: fixture.eventId },
      }),
      prisma.outboxEvent.findUniqueOrThrow({
        where: { id: pendingEvent.id },
      }),
    ]);

    expect(recoveredTickets).toHaveLength(2);
    expect(recoveredEvent.processedAt).not.toBeNull();
  }, 30_000);


  it("TC-17: a failed webhook arriving after success cannot downgrade a paid booking", async () => {
    const fixture = await createFixture(1);
    const { booking, payment } = await createBookingAndPayment(fixture);

    await paymentsService.processWebhook({
      event_id: `evt-tc17-success-${randomUUID()}`,
      type: "payment.succeeded",
      payment_ref: payment.providerRef!,
      amount: 100,
    });

    await outboxWorker.processPendingEvents();
    await waitForTickets(prisma, fixture.eventId, 1);

    await paymentsService.processWebhook({
      event_id: `evt-tc17-failure-${randomUUID()}`,
      type: "payment.failed",
      payment_ref: payment.providerRef!,
      amount: 100,
    });

    const [updatedBooking, updatedPayment, tickets] = await Promise.all([
      prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      }),
      prisma.payment.findUniqueOrThrow({
        where: { id: payment.id },
      }),
      prisma.ticket.findMany({
        where: { eventId: fixture.eventId },
      }),
    ]);

    expect(updatedBooking.status).toBe("CONFIRMED");
    expect(updatedPayment.status).toBe("SUCCEEDED");
    expect(tickets).toHaveLength(1);
  }, 30_000);

  it("does not resurrect a failed payment when a success webhook arrives later", async () => {
    const fixture = await createFixture(1);
    const { booking, payment } = await createBookingAndPayment(fixture);

    await paymentsService.processWebhook({
      event_id: `evt-fail-first-${randomUUID()}`,
      type: "payment.failed",
      payment_ref: payment.providerRef!,
      amount: 100,
    });

    const result = await paymentsService.processWebhook({
      event_id: `evt-success-later-${randomUUID()}`,
      type: "payment.succeeded",
      payment_ref: payment.providerRef!,
      amount: 100,
    });

    const [updatedBooking, updatedPayment, tickets] = await Promise.all([
      prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      }),
      prisma.payment.findUniqueOrThrow({
        where: { id: payment.id },
      }),
      prisma.ticket.findMany({
        where: { eventId: fixture.eventId },
      }),
    ]);

    expect(result).toMatchObject({
      received: true,
      processed: false,
      reason: "Payment is already in a terminal state",
    });

    expect(updatedBooking.status).toBe("EXPIRED");
    expect(updatedPayment.status).toBe("FAILED");
    expect(tickets).toHaveLength(0);
  }, 30_000);

  it("TC-18: a late successful payment cannot reclaim seats already sold to another customer", async () => {
    const fixture = await createFixture(1);

    const originalCustomerId = fixture.userIds[1]!;
    const newCustomerId = fixture.userIds[2]!;

    const { booking: expiredBooking, payment } =
      await createBookingAndPayment(fixture, {
        userId: originalCustomerId,
        bookingStatus: "EXPIRED",
        expiresAt: new Date(Date.now() - 60_000),
      });

    const { booking: newOwnerBooking } =
      await createBookingAndPayment(fixture, {
        userId: newCustomerId,
        bookingStatus: "CONFIRMED",
        seatIds: [fixture.seatIds[0]!],
      });

    const result = await paymentsService.processWebhook({
      event_id: `evt-tc18-${randomUUID()}`,
      type: "payment.succeeded",
      payment_ref: payment.providerRef!,
      amount: 100,
    });

    const [originalBooking, originalPayment, newOwner, refund] =
      await Promise.all([
        prisma.booking.findUniqueOrThrow({
          where: { id: expiredBooking.id },
        }),
        prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
        }),
        prisma.booking.findUniqueOrThrow({
          where: { id: newOwnerBooking.id },
        }),
        prisma.refund.findFirst({
          where: { bookingId: expiredBooking.id },
        }),
      ]);

    expect(result).toMatchObject({
      status: "REFUND_PENDING",
    });
    expect(originalBooking.status).toBe("EXPIRED");
    expect(originalPayment.status).toBe("REFUND_PENDING");
    expect(newOwner.status).toBe("CONFIRMED");
    expect(refund).not.toBeNull();
    expect(refund?.amountPoisha).toBe(payment.amountPoisha);
    expect(refund?.status).toBe("PENDING");
  }, 30_000);
});
