
import dotenv from "dotenv";

dotenv.config({ path: "apps/server/.env" });

const { default: prisma } = await import("../src/index.ts");

const ORGANIZER_EMAIL = "organizer@ticketing.local";

const ORGANIZER_ID = "10000000-0000-4000-8000-000000000001";
const VENUE_ID = "20000000-0000-4000-8000-000000000001";
const EVENT_ID = "30000000-0000-4000-8000-000000000001";

const sections = [
  { code: "A", name: "VIP A", seatCount: 10, pricePoisha: 350000, seatsPerRow: 5 },
  { code: "B", name: "VIP B", seatCount: 10, pricePoisha: 350000, seatsPerRow: 5 },
  { code: "C", name: "GOLD C", seatCount: 12, pricePoisha: 225000, seatsPerRow: 4 },
  { code: "D", name: "GOLD D", seatCount: 12, pricePoisha: 225000, seatsPerRow: 4 },
  { code: "E", name: "GOLD E", seatCount: 12, pricePoisha: 225000, seatsPerRow: 4 },
  { code: "F", name: "GOLD F", seatCount: 12, pricePoisha: 225000, seatsPerRow: 4 },
  { code: "G", name: "SILVER G", seatCount: 15, pricePoisha: 127500, seatsPerRow: 5 },
  { code: "H", name: "SILVER H", seatCount: 15, pricePoisha: 127500, seatsPerRow: 5 },
  { code: "J", name: "SILVER J", seatCount: 15, pricePoisha: 127500, seatsPerRow: 5 },
  { code: "K", name: "SILVER K", seatCount: 15, pricePoisha: 127500, seatsPerRow: 5 },
  { code: "L", name: "SILVER L", seatCount: 15, pricePoisha: 127500, seatsPerRow: 5 },
  { code: "M", name: "SILVER M", seatCount: 15, pricePoisha: 127500, seatsPerRow: 5 },
];

async function main() {
  const passwordHash = await Bun.password.hash("DemoOrganizer123!");

  await prisma.user.upsert({
    where: { email: ORGANIZER_EMAIL },
    update: { role: "ORGANIZER", name: "Demo Organizer" },
    create: {
      id: ORGANIZER_ID,
      email: ORGANIZER_EMAIL,
      name: "Demo Organizer",
      passwordHash,
      role: "ORGANIZER",
    },
  });

  await prisma.venue.upsert({
    where: { id: VENUE_ID },
    update: { name: "Dhaka Winter Concert Venue" },
    create: {
      id: VENUE_ID,
      name: "Dhaka Winter Concert Venue",
      address: "Dhaka, Bangladesh",
    },
  });

  await prisma.event.upsert({
    where: { id: EVENT_ID },
    update: {
      name: "Dhaka Winter Concert",
      status: "PUBLISHED",
    },
    create: {
      id: EVENT_ID,
      organizerId: ORGANIZER_ID,
      venueId: VENUE_ID,
      name: "Dhaka Winter Concert",
      description: "Live winter concert in Dhaka.",
      status: "PUBLISHED",
      startsAt: new Date("2027-01-15T19:00:00+06:00"),
      endsAt: new Date("2027-01-15T23:00:00+06:00"),
      timezone: "Asia/Dhaka",
    },
  });

  let totalSeats = 0;

  for (const section of sections) {
    const venueSection = await prisma.venueSection.upsert({
      where: {
        venueId_code: {
          venueId: VENUE_ID,
          code: section.code,
        },
      },
      update: { name: section.name },
      create: {
        venueId: VENUE_ID,
        name: section.name,
        code: section.code,
      },
    });

    await prisma.eventSectionPricing.upsert({
      where: {
        eventId_venueSectionId: {
          eventId: EVENT_ID,
          venueSectionId: venueSection.id,
        },
      },
      update: { pricePoisha: section.pricePoisha },
      create: {
        eventId: EVENT_ID,
        venueSectionId: venueSection.id,
        pricePoisha: section.pricePoisha,
      },
    });

    const seats = Array.from(
      { length: section.seatCount },
      (_, index) => {
        const row = String.fromCharCode(
          65 + Math.floor(index / section.seatsPerRow),
        );

        const number = (index % section.seatsPerRow) + 1;

        return {
          venueSectionId: venueSection.id,
          row,
          number,
          label: `${section.code}-${row}${number}`,
        };
      },
    );

    const result = await prisma.seat.createMany({
      data: seats,
      skipDuplicates: true,
    });

    totalSeats += section.seatCount;

    console.log(
      `${section.name}: ${result.count} new seats, ${section.seatCount} configured`,
    );
  }

  const actualSeatCount = await prisma.seat.count({
    where: {
      section: { venueId: VENUE_ID },
    },
  });

  if (actualSeatCount !== 158 || totalSeats !== 158) {
    throw new Error(
      `Seat count mismatch: expected 158, found ${actualSeatCount}`,
    );
  }

  console.log("\nSeed completed successfully.");
  console.log(`Event: Dhaka Winter Concert`);
  console.log(`Event ID: ${EVENT_ID}`);
  console.log(`Total seats: ${actualSeatCount}`);
  console.log(`Organizer: ${ORGANIZER_EMAIL}`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
