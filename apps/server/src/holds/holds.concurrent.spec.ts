
import prisma from "@event-ticketing-platform/db";
import { ConflictException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { PrismaService } from "../database/prisma.service";
import { HoldsService } from "./holds.service";

const holdsService = new HoldsService(new PrismaService(prisma), {
  publishSeatMapChanged: () => { },
} as never);

const suffix = randomUUID();
const eventId = randomUUID();
const organizerId = randomUUID();
const venueId = randomUUID();
const sectionId = randomUUID();

const testUsers = Array.from({ length: 92 }, () => ({
  id: randomUUID(),
  email: `hold-test-${randomUUID()}@example.test`,
  passwordHash: "integration-test-only",
  name: "Hold Integration Test",
  role: "CUSTOMER" as const,
}));

const rows = [
  { name: "TC05", count: 7 },
  { name: "TC07", count: 7 },
  ...Array.from({ length: 20 }, (_, i) => ({
    name: `TC06-${i + 1}`,
    count: 5,
  })),
];

const seatsByRow = new Map<string, string[]>();

async function createFixture() {
  await prisma.user.createMany({
    data: [
      {
        id: organizerId,
        email: `organizer-${suffix}@example.test`,
        passwordHash: "integration-test-only",
        name: "Test Organizer",
        role: "ORGANIZER",
      },
      ...testUsers,
    ],
  });

  await prisma.venue.create({
    data: {
      id: venueId,
      name: `Concurrency Test Venue ${suffix}`,
    },
  });

  await prisma.venueSection.create({
    data: {
      id: sectionId,
      venueId,
      name: "Test Section",
      code: "TEST",
    },
  });

  await prisma.event.create({
    data: {
      id: eventId,
      organizerId,
      venueId,
      name: `Concurrency Test Event ${suffix}`,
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
      pricePoisha: 100000,
    },
  });

  const seatData = rows.flatMap((row) => {
    const ids = Array.from(
      { length: row.count },
      () => randomUUID(),
    );

    seatsByRow.set(row.name, ids);

    return ids.map((id, index) => ({
      id,
      venueSectionId: sectionId,
      row: row.name,
      number: index + 1,
      label: `${row.name}-${index + 1}`,
    }));
  });

  await prisma.seat.createMany({ data: seatData });
}

async function cleanupFixture() {
  await prisma.seatHoldRequest.deleteMany({
    where: { eventId },
  });

  await prisma.seatHold.deleteMany({
    where: { eventId },
  });

  await prisma.eventSectionPricing.deleteMany({
    where: { eventId },
  });

  await prisma.seat.deleteMany({
    where: { venueSectionId: sectionId },
  });

  await prisma.event.deleteMany({
    where: { id: eventId },
  });

  await prisma.venueSection.deleteMany({
    where: { id: sectionId },
  });

  await prisma.venue.deleteMany({
    where: { id: venueId },
  });

  await prisma.user.deleteMany({
    where: {
      id: {
        in: [organizerId, ...testUsers.map((user) => user.id)],
      },
    },
  });
}

async function attemptHold(
  userId: string,
  seatIds: string[],
  key: string,
) {
  try {
    const result = await holdsService.createHold(
      userId,
      eventId,
      seatIds,
      key,
    );

    return { success: true as const, result };
  } catch (error) {
    if (error instanceof ConflictException) {
      return {
        success: false as const,
        status: error.getStatus(),
        response: error.getResponse(),
      };
    }

    throw error;
  }
}

describe("HoldsService PostgreSQL concurrency", () => {
  beforeAll(async () => {
    await prisma.$connect();
    await createFixture();
  }, 30_000);

  afterAll(async () => {
    try {
      await cleanupFixture();
    } finally {
      await prisma.$disconnect();
    }
  }, 30_000);

  it("TC-05: only one of 50 concurrent requests can hold the same seats", async () => {
    const seats = seatsByRow.get("TC05")!;
    const requestedSeats = [seats[2]!, seats[3]!];

    const results = await Promise.all(
      testUsers.slice(0, 50).map((user, index) =>
        attemptHold(
          user.id,
          requestedSeats,
          `tc05-${suffix}-${index}`,
        ),
      ),
    );

    expect(results.filter((result) => result.success)).toHaveLength(1);

    const conflicts = results.filter((result) => !result.success);

    expect(conflicts).toHaveLength(49);
    expect(
      conflicts.every(
        (result) =>
          !result.success &&
          result.status === 409 &&
          typeof result.response === "object" &&
          result.response !== null &&
          "unavailableSeatIds" in result.response &&
          Array.isArray(result.response.unavailableSeatIds) &&
          result.response.unavailableSeatIds.length === 2,
      ),
    ).toBe(true);
  }, 60_000);

  it("TC-06: competing requests never leave the middle seat lonely", async () => {
    for (let round = 0; round < 20; round++) {
      const seats = seatsByRow.get(`TC06-${round + 1}`)!;

      const firstUser = testUsers[50 + round * 2]!;
      const secondUser = testUsers[51 + round * 2]!;

      const [leftResult, rightResult] = await Promise.all([
        attemptHold(
          firstUser.id,
          [seats[0]!, seats[1]!],
          `tc06-left-${suffix}-${round}`,
        ),
        attemptHold(
          secondUser.id,
          [seats[3]!, seats[4]!],
          `tc06-right-${suffix}-${round}`,
        ),
      ]);

      expect(
        Number(leftResult.success) + Number(rightResult.success),
      ).toBe(1);

      const middleSeat = seats[2]!;

      const middleHold = await prisma.seatHold.findFirst({
        where: {
          eventId,
          seatId: middleSeat,
          status: "ACTIVE",
          expiresAt: { gt: new Date() },
        },
      });

      const leftSoldOrHeld = await prisma.seatHold.findFirst({
        where: {
          eventId,
          seatId: seats[1]!,
          status: "ACTIVE",
          expiresAt: { gt: new Date() },
        },
      });

      const rightSoldOrHeld = await prisma.seatHold.findFirst({
        where: {
          eventId,
          seatId: seats[3]!,
          status: "ACTIVE",
          expiresAt: { gt: new Date() },
        },
      });

      // The middle seat must not be free while both neighbours are held.
      if (!middleHold) {
        expect(leftSoldOrHeld && rightSoldOrHeld).toBeFalsy();
      }
    }
  }, 60_000);

  it("TC-07: reversed seat order does not cause duplicate holds or deadlocks", async () => {
    const seats = seatsByRow.get("TC07")!;
    const firstUser = testUsers[90]!;
    const secondUser = testUsers[91]!;

    const [first, second] = await Promise.all([
      attemptHold(
        firstUser.id,
        [seats[2]!, seats[3]!],
        `tc07-forward-${suffix}`,
      ),
      attemptHold(
        secondUser.id,
        [seats[3]!, seats[2]!],
        `tc07-reverse-${suffix}`,
      ),
    ]);

    expect(Number(first.success) + Number(second.success)).toBe(1);

    const activeHolds = await prisma.seatHold.findMany({
      where: {
        eventId,
        seatId: { in: [seats[2]!, seats[3]!] },
        status: "ACTIVE",
        expiresAt: { gt: new Date() },
      },
    });

    expect(activeHolds).toHaveLength(2);
    expect(new Set(activeHolds.map((hold) => hold.groupId)).size).toBe(1);
  }, 30_000);
});
