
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
import { ReportsService } from "./reports.service";

const reportsService = new ReportsService(new PrismaService(prisma));

const capturedQueries: string[] = [];

const queryLogger = prisma as unknown as {
  $on: (
    event: "query",
    callback: (event: { query: string }) => void,
  ) => void;
};

queryLogger.$on("query", (event) => {
  capturedQueries.push(event.query);
});

const fixtures: {
  eventId: string;
  venueId: string;
  sectionId: string;
  userIds: string[];
  bookingIds: string[];
  paymentIds: string[];
}[] = [];

async function createFixture() {
  const suffix = randomUUID();
  const organizerId = randomUUID();
  const anotherOrganizerId = randomUUID();
  const customerId = randomUUID();
  const venueId = randomUUID();
  const sectionId = randomUUID();
  const eventId = randomUUID();

  const fixture = {
    eventId,
    venueId,
    sectionId,
    userIds: [organizerId, anotherOrganizerId, customerId],
    bookingIds: [] as string[],
    paymentIds: [] as string[],
  };

  fixtures.push(fixture);

  await prisma.user.createMany({
    data: [
      {
        id: organizerId,
        email: `report-organizer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Report Organizer",
        role: "ORGANIZER",
      },
      {
        id: anotherOrganizerId,
        email: `report-other-organizer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Other Report Organizer",
        role: "ORGANIZER",
      },
      {
        id: customerId,
        email: `report-customer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Report Customer",
        role: "CUSTOMER",
      },
    ],
  });

  await prisma.venue.create({
    data: {
      id: venueId,
      name: `Report Venue ${suffix}`,
    },
  });

  await prisma.venueSection.create({
    data: {
      id: sectionId,
      venueId,
      name: "Report Section",
      code: "RPT",
    },
  });

  await prisma.event.create({
    data: {
      id: eventId,
      organizerId,
      venueId,
      name: `Report Event ${suffix}`,
      status: "PUBLISHED",
      startsAt: new Date("2027-01-15T13:00:00.000Z"),
      endsAt: new Date("2027-01-15T16:00:00.000Z"),
      timezone: "Asia/Dhaka",
    },
  });

  return fixture;
}

async function createPaidBooking(
  fixture: (typeof fixtures)[number],
  createdAt: Date,
  totalPoisha: number,
) {
  const bookingId = randomUUID();
  const paymentId = randomUUID();

  await prisma.booking.create({
    data: {
      id: bookingId,
      eventId: fixture.eventId,
      userId: fixture.userIds[2]!,
      status: "CONFIRMED",
      idempotencyKey: `report-booking-${randomUUID()}`,
      subtotalPoisha: totalPoisha,
      discountPoisha: 0,
      feePoisha: 0,
      vatPoisha: 0,
      totalPoisha,
      currency: "BDT",
      expiresAt: new Date(createdAt.getTime() + 8 * 60 * 1000),
      createdAt,
    },
  });

  await prisma.payment.create({
    data: {
      id: paymentId,
      bookingId,
      provider: "FAKE_GATEWAY",
      providerRef: `REPORT-${paymentId}`,
      idempotencyKey: `report-payment-${paymentId}`,
      amountPoisha: totalPoisha,
      currency: "BDT",
      status: "SUCCEEDED",
    },
  });

  fixture.bookingIds.push(bookingId);
  fixture.paymentIds.push(paymentId);

  return { bookingId, paymentId };
}

async function cleanupFixture(fixture: (typeof fixtures)[number]) {
  await prisma.refund.deleteMany({
    where: { bookingId: { in: fixture.bookingIds } },
  });

  await prisma.paymentWebhookEvent.deleteMany({
    where: { paymentId: { in: fixture.paymentIds } },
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

describe("ReportsService PostgreSQL integration", () => {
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

  it("groups paid revenue by Dhaka day and includes zero-booking days", async () => {
    const fixture = await createFixture();

    // 2026-12-30 23:30 in Dhaka.
    await createPaidBooking(
      fixture,
      new Date("2026-12-30T17:30:00.000Z"),
      10000,
    );

    // 2026-12-31 00:30 in Dhaka.
    await createPaidBooking(
      fixture,
      new Date("2026-12-30T18:30:00.000Z"),
      20000,
    );

    const result = await reportsService.getDailyRevenue(
      fixture.userIds[0]!,
      fixture.eventId,
      "2026-12-30",
      "2027-01-01",
    );

    expect(result.days).toHaveLength(3);

    expect(result.days).toEqual([
      {
        date: "2026-12-30",
        revenuePoisha: 10000,
        bookingCount: 1,
        refundedPoisha: 0,
      },
      {
        date: "2026-12-31",
        revenuePoisha: 20000,
        bookingCount: 1,
        refundedPoisha: 0,
      },
      {
        date: "2027-01-01",
        revenuePoisha: 0,
        bookingCount: 0,
        refundedPoisha: 0,
      },
    ]);
  });

  it("counts only successful refunds", async () => {
    const fixture = await createFixture();

    const { bookingId, paymentId } = await createPaidBooking(
      fixture,
      new Date("2026-12-30T17:30:00.000Z"),
      10000,
    );

    await prisma.refund.createMany({
      data: [
        {
          bookingId,
          paymentId,
          amountPoisha: 3000,
          status: "SUCCEEDED",
          createdAt: new Date("2026-12-30T17:45:00.000Z"),
        },
        {
          bookingId,
          paymentId,
          amountPoisha: 2000,
          status: "PENDING",
          createdAt: new Date("2026-12-30T17:50:00.000Z"),
        },
      ],
    });

    const result = await reportsService.getDailyRevenue(
      fixture.userIds[0]!,
      fixture.eventId,
      "2026-12-30",
      "2026-12-30",
    );

    expect(result.days[0]?.revenuePoisha).toBe(10000);
    expect(result.days[0]?.bookingCount).toBe(1);
    expect(result.days[0]?.refundedPoisha).toBe(3000);
  });

  it("prevents another organizer from viewing the event report", async () => {
    const fixture = await createFixture();

    await expect(
      reportsService.getDailyRevenue(
        fixture.userIds[1]!,
        fixture.eventId,
        "2026-12-30",
        "2026-12-30",
      ),
    ).rejects.toThrow("You do not own this event");
  });


  it("attributes refunds only to the section containing the refunded seat", async () => {
    const fixture = await createFixture();

    const secondSectionId = randomUUID();
    const firstSeatId = randomUUID();
    const secondSeatId = randomUUID();

    await prisma.venueSection.create({
      data: {
        id: secondSectionId,
        venueId: fixture.venueId,
        name: "Second Report Section",
        code: "RPT2",
      },
    });

    await prisma.eventSectionPricing.createMany({
      data: [
        {
          eventId: fixture.eventId,
          venueSectionId: fixture.sectionId,
          pricePoisha: 10000,
        },
        {
          eventId: fixture.eventId,
          venueSectionId: secondSectionId,
          pricePoisha: 10000,
        },
      ],
    });

    await prisma.seat.createMany({
      data: [
        {
          id: firstSeatId,
          venueSectionId: fixture.sectionId,
          row: "A",
          number: 1,
          label: "A-1",
        },
        {
          id: secondSeatId,
          venueSectionId: secondSectionId,
          row: "A",
          number: 1,
          label: "A-1",
        },
      ],
    });

    const { bookingId, paymentId } = await createPaidBooking(
      fixture,
      new Date("2026-12-30T17:30:00.000Z"),
      20000,
    );

    const firstBookingSeatId = randomUUID();
    const secondBookingSeatId = randomUUID();

    await prisma.bookingSeat.createMany({
      data: [
        {
          id: firstBookingSeatId,
          bookingId,
          eventId: fixture.eventId,
          seatId: firstSeatId,
          status: "REFUNDED",
          basePricePoisha: 10000,
          discountPoisha: 0,
          finalPricePoisha: 10000,
        },
        {
          id: secondBookingSeatId,
          bookingId,
          eventId: fixture.eventId,
          seatId: secondSeatId,
          status: "ACTIVE",
          basePricePoisha: 10000,
          discountPoisha: 0,
          finalPricePoisha: 10000,
        },
      ],
    });

    const refund = await prisma.refund.create({
      data: {
        bookingId,
        paymentId,
        amountPoisha: 9000,
        status: "SUCCEEDED",
        reason: "Integration test",
      },
    });

    await prisma.refundAllocation.create({
      data: {
        refundId: refund.id,
        bookingSeatId: firstBookingSeatId,
        amountPoisha: 9000,
      },
    });

    const result = await reportsService.getSectionOccupancy(
      fixture.userIds[0]!,
      fixture.eventId,
    );

    expect(result.sections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sectionId: fixture.sectionId,
          refundedPoisha: 9000,
          seatsSold: 0,
        }),
        expect.objectContaining({
          sectionId: secondSectionId,
          refundedPoisha: 0,
          seatsSold: 1,
        }),
      ]),
    );
  });


  it("searches organizer bookings by customer email and filters by status", async () => {
    const fixture = await createFixture();

    const first = await createPaidBooking(
      fixture,
      new Date("2026-12-30T17:30:00.000Z"),
      10000,
    );

    const second = await createPaidBooking(
      fixture,
      new Date("2026-12-30T18:30:00.000Z"),
      20000,
    );

    await prisma.booking.update({
      where: { id: second.bookingId },
      data: { status: "PARTIALLY_REFUNDED" },
    });

    const result = await reportsService.getOrganizerBookings(
      fixture.userIds[0]!,
      fixture.eventId,
      {
        search: "REPORT-CUSTOMER",
        status: "PARTIALLY_REFUNDED",
        limit: 25,
      },
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.id).toBe(second.bookingId);
    expect(result.items[0]?.status).toBe("PARTIALLY_REFUNDED");
    expect(result.items[0]?.customer.email).toContain(
      "report-customer-",
    );

    expect(first.bookingId).not.toBe(result.items[0]?.id);
  });

  it("paginates organizer bookings using a cursor without duplicates", async () => {
    const fixture = await createFixture();

    const first = await createPaidBooking(
      fixture,
      new Date("2026-12-30T17:30:00.000Z"),
      10000,
    );

    const second = await createPaidBooking(
      fixture,
      new Date("2026-12-30T18:30:00.000Z"),
      20000,
    );

    const third = await createPaidBooking(
      fixture,
      new Date("2026-12-30T19:30:00.000Z"),
      30000,
    );

    const firstPage = await reportsService.getOrganizerBookings(
      fixture.userIds[0]!,
      fixture.eventId,
      { limit: 2 },
    );

    expect(firstPage.items.map((booking) => booking.id)).toEqual([
      third.bookingId,
      second.bookingId,
    ]);
    expect(firstPage.hasMore).toBe(true);
    expect(firstPage.nextCursor).toBe(second.bookingId);

    const secondPage = await reportsService.getOrganizerBookings(
      fixture.userIds[0]!,
      fixture.eventId,
      {
        limit: 2,
        cursor: firstPage.nextCursor!,
      },
    );

    expect(secondPage.items.map((booking) => booking.id)).toEqual([
      first.bookingId,
    ]);
    expect(secondPage.hasMore).toBe(false);
    expect(secondPage.nextCursor).toBeNull();
  });

  it("prevents another organizer from listing event bookings", async () => {
    const fixture = await createFixture();

    await expect(
      reportsService.getOrganizerBookings(
        fixture.userIds[1]!,
        fixture.eventId,
        { limit: 25 },
      ),
    ).rejects.toThrow("You do not own this event");
  });

  it("uses a constant number of SQL queries for 10 and 100 booking rows", async () => {
    const fixture = await createFixture();
    const now = new Date();

    const queryTestBookings = Array.from({ length: 100 }, (_, index) => ({
      id: randomUUID(),
      eventId: fixture.eventId,
      userId: fixture.userIds[2]!,
      status: "CONFIRMED" as const,
      idempotencyKey: `report-query-count-${randomUUID()}`,
      subtotalPoisha: 10000,
      discountPoisha: 0,
      feePoisha: 0,
      vatPoisha: 0,
      totalPoisha: 10000,
      currency: "BDT",
      expiresAt: new Date(now.getTime() + 8 * 60 * 1000),
      createdAt: new Date(now.getTime() + index),
    }));

    fixture.bookingIds.push(...queryTestBookings.map((booking) => booking.id));

    await prisma.booking.createMany({
      data: queryTestBookings,
    });

    capturedQueries.length = 0;

    const ten = await reportsService.getOrganizerBookings(
      fixture.userIds[0]!,
      fixture.eventId,
      { limit: 10 },
    );

    const tenQueryCount = capturedQueries.length;

    capturedQueries.length = 0;

    const hundred = await reportsService.getOrganizerBookings(
      fixture.userIds[0]!,
      fixture.eventId,
      { limit: 100 },
    );

    const hundredQueryCount = capturedQueries.length;

    expect(ten.items).toHaveLength(10);
    expect(hundred.items).toHaveLength(100);
    expect(tenQueryCount).toBe(hundredQueryCount);
    expect(tenQueryCount).toBeGreaterThan(0);

    console.log({
      tenRows: tenQueryCount,
      hundredRows: hundredQueryCount,
    });
  });
});
