import dotenv from "dotenv";
import { randomUUID } from "node:crypto";

dotenv.config({ path: "apps/server/.env" });

const { default: prisma } = await import("../src/index");

const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const VENUE_ID = "50000000-0000-4000-8000-000000000001";
const ORGANIZER_ID = "10000000-0000-4000-8000-000000000001";

const BOOKING_COUNT = 200_000;
const CUSTOMER_COUNT = 1_000;
const BATCH_SIZE = 1_000;

const CUSTOMER_EMAIL_PREFIX = "performance.customer.";

const SECTIONS = [
  { id: "51000000-0000-4000-8000-000000000001", code: "P1", name: "Performance Gold A" },
  { id: "51000000-0000-4000-8000-000000000002", code: "P2", name: "Performance Gold B" },
  { id: "51000000-0000-4000-8000-000000000003", code: "P3", name: "Performance Silver A" },
  { id: "51000000-0000-4000-8000-000000000004", code: "P4", name: "Performance Silver B" },
];

const TICKET_PRICE_POISHA = 100_000;

async function insertBatches<T>(
  rows: T[],
  insert: (batch: T[]) => Promise<unknown>,
  label: string,
) {
  for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
    const batch = rows.slice(offset, offset + BATCH_SIZE);
    await insert(batch);

    const completed = Math.min(offset + batch.length, rows.length);
    console.log(`${label}: ${completed.toLocaleString()} / ${rows.length.toLocaleString()}`);
  }
}

function bookingDate(index: number): Date {
  // Spread bookings over 27 Dhaka business days.
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  const end = Date.UTC(2026, 11, 28, 0, 0, 0);

  return new Date(start + Math.floor((index / BOOKING_COUNT) * (end - start)));
}

async function main() {
  console.log("Checking whether the performance dataset already exists...");

  const existingEvent = await prisma.event.findUnique({
    where: { id: EVENT_ID },
  });

  if (existingEvent) {
    throw new Error(
      "Performance event already exists. Refusing to duplicate the dataset.",
    );
  }

  const existingCustomers = await prisma.user.count({
    where: { email: { startsWith: CUSTOMER_EMAIL_PREFIX } },
  });

  if (existingCustomers > 0) {
    throw new Error(
      `Found ${existingCustomers} existing performance customers. Refusing to continue.`,
    );
  }

  const organizer = await prisma.user.findUnique({
    where: { id: ORGANIZER_ID },
  });

  if (!organizer || organizer.role !== "ORGANIZER") {
    throw new Error("Run the normal seed first. The demo organizer is missing.");
  }

  console.log("Creating performance venue and event...");

  await prisma.venue.create({
    data: {
      id: VENUE_ID,
      name: "Performance Test Venue",
      address: "Dhaka, Bangladesh",
    },
  });

  await prisma.event.create({
    data: {
      id: EVENT_ID,
      organizerId: ORGANIZER_ID,
      venueId: VENUE_ID,
      name: "Performance Test Event - 200K Bookings",
      description: "Dedicated dataset for report performance testing.",
      status: "PUBLISHED",
      startsAt: new Date("2027-01-15T19:00:00+06:00"),
      endsAt: new Date("2027-01-15T23:00:00+06:00"),
      timezone: "Asia/Dhaka",
    },
  });

  await prisma.venueSection.createMany({
    data: SECTIONS.map((section) => ({
      id: section.id,
      venueId: VENUE_ID,
      code: section.code,
      name: section.name,
    })),
  });

  await prisma.eventSectionPricing.createMany({
    data: SECTIONS.map((section) => ({
      eventId: EVENT_ID,
      venueSectionId: section.id,
      pricePoisha: TICKET_PRICE_POISHA,
    })),
  });

  console.log("Creating customer accounts...");

  const passwordHash = await Bun.password.hash("PerformanceCustomer123!");

  const customers = Array.from({ length: CUSTOMER_COUNT }, (_, index) => ({
    id: randomUUID(),
    email: `${CUSTOMER_EMAIL_PREFIX}${String(index + 1).padStart(4, "0")}@ticketing.local`,
    name: `Performance Customer ${index + 1}`,
    passwordHash,
    role: "CUSTOMER" as const,
  }));

  await insertBatches(
    customers,
    (batch) => prisma.user.createMany({ data: batch }),
    "Customers",
  );

  console.log("Generating 200,000 seats...");

  const seats: {
    id: string;
    venueSectionId: string;
    row: string;
    number: number;
    label: string;
  }[] = [];

  const seatsPerSection = BOOKING_COUNT / SECTIONS.length;
  const seatsPerRow = 100;

  for (const section of SECTIONS) {
    for (let index = 0; index < seatsPerSection; index++) {
      const row = `R${String(Math.floor(index / seatsPerRow) + 1).padStart(4, "0")}`;
      const number = (index % seatsPerRow) + 1;

      seats.push({
        id: randomUUID(),
        venueSectionId: section.id,
        row,
        number,
        label: `${row}-${number}`,
      });
    }
  }

  await insertBatches(
    seats,
    (batch) => prisma.seat.createMany({ data: batch }),
    "Seats",
  );

  console.log("Generating 200,000 bookings...");

  const bookings = [];
  const bookingSeats = [];
  const payments = [];
  const tickets = [];

  for (let index = 0; index < BOOKING_COUNT; index++) {
    const bookingId = randomUUID();
    const bookingSeatId = randomUUID();
    const paymentId = randomUUID();
    const createdAt = bookingDate(index);
    const seat = seats[index];
    const customer = customers[index % CUSTOMER_COUNT];

    if (!seat || !customer) {
      throw new Error(`Missing seat or customer at booking index ${index}`);
    }

    bookings.push({
      id: bookingId,
      eventId: EVENT_ID,
      userId: customer.id,
      status: "CONFIRMED" as const,
      idempotencyKey: `performance-booking-${bookingId}`,
      subtotalPoisha: TICKET_PRICE_POISHA,
      discountPoisha: 0,
      feePoisha: 0,
      vatPoisha: 0,
      totalPoisha: TICKET_PRICE_POISHA,
      currency: "BDT",
      expiresAt: new Date(createdAt.getTime() + 8 * 60 * 1000),
      createdAt,
      updatedAt: createdAt,
    });

    bookingSeats.push({
      id: bookingSeatId,
      bookingId,
      eventId: EVENT_ID,
      seatId: seat.id,
      status: "ACTIVE" as const,
      basePricePoisha: TICKET_PRICE_POISHA,
      discountPoisha: 0,
      finalPricePoisha: TICKET_PRICE_POISHA,
    });

    payments.push({
      id: paymentId,
      bookingId,
      provider: "FAKE_GATEWAY",
      providerRef: `PERF-PAY-${bookingId}`,
      idempotencyKey: `performance-payment-${bookingId}`,
      amountPoisha: TICKET_PRICE_POISHA,
      currency: "BDT",
      status: "SUCCEEDED" as const,
      createdAt,
      updatedAt: createdAt,
    });

    tickets.push({
      id: randomUUID(),
      bookingSeatId,
      eventId: EVENT_ID,
      code: `PERF-TICKET-${String(index + 1).padStart(6, "0")}`,
      issuedAt: createdAt,
    });
  }

  await insertBatches(
    bookings,
    (batch) => prisma.booking.createMany({ data: batch }),
    "Bookings",
  );

  await insertBatches(
    bookingSeats,
    (batch) => prisma.bookingSeat.createMany({ data: batch }),
    "Booking seats",
  );

  await insertBatches(
    payments,
    (batch) => prisma.payment.createMany({ data: batch }),
    "Payments",
  );

  await insertBatches(
    tickets,
    (batch) => prisma.ticket.createMany({ data: batch }),
    "Tickets",
  );

  console.log("\nPerformance dataset created successfully.");
  console.log(`Event ID: ${EVENT_ID}`);
  console.log(`Customers: ${CUSTOMER_COUNT}`);
  console.log(`Bookings: ${BOOKING_COUNT}`);
  console.log(`Seats: ${seats.length}`);
  console.log(`Payments: ${payments.length}`);
  console.log(`Tickets: ${tickets.length}`);
  console.log("Customer password: PerformanceCustomer123!");
}

main()
  .catch((error) => {
    console.error("Performance seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });