
import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

type SeatAvailability = "AVAILABLE" | "HELD" | "SOLD";

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) { }

  async findOrganizerEvents(
    organizerId: string,
  ): Promise<
    {
      id: string;
      name: string;
      status: string;
      startsAt: Date;
      endsAt: Date;
      timezone: string;
      venue: {
        name: string;
        address: string | null;
      };
    }[]
  > {
    return this.prisma.client.event.findMany({
      where: {
        organizerId,
      },
      select: {
        id: true,
        name: true,
        status: true,
        startsAt: true,
        endsAt: true,
        timezone: true,
        venue: {
          select: {
            name: true,
            address: true,
          },
        },
      },
      orderBy: {
        startsAt: "asc",
      },
    });
  }

  async findPublishedEvents() {
    return this.prisma.client.event.findMany({
      where: {
        status: "PUBLISHED",
      },
      select: {
        id: true,
        name: true,
        description: true,
        startsAt: true,
        endsAt: true,
        timezone: true,
        venue: {
          select: {
            name: true,
            address: true,
          },
        },
        sectionPrices: {
          select: {
            pricePoisha: true,
            section: {
              select: {
                id: true,
                name: true,
                code: true,
                seats: {
                  select: {
                    id: true,
                    row: true,
                    number: true,
                    label: true,
                  },
                  orderBy: [{ row: "asc" }, { number: "asc" }],
                },
              },
            },
          },
        },
      },
      orderBy: {
        startsAt: "asc",
      },
    });
  }

  async findEventById(eventId: string) {
    const event = await this.prisma.client.event.findFirst({
      where: {
        id: eventId,
        status: "PUBLISHED",
      },
      select: {
        id: true,
        name: true,
        description: true,
        startsAt: true,
        endsAt: true,
        timezone: true,
        venue: {
          select: {
            name: true,
            address: true,
          },
        },
        sectionPrices: {
          select: {
            pricePoisha: true,
            section: {
              select: {
                id: true,
                name: true,
                code: true,
                seats: {
                  select: {
                    id: true,
                    row: true,
                    number: true,
                    label: true,
                  },
                  orderBy: [{ row: "asc" }, { number: "asc" }],
                },
              },
            },
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundException("Event not found");
    }

    const now = new Date();

    const seatIds = event.sectionPrices.flatMap((sectionPrice) =>
      sectionPrice.section.seats.map((seat) => seat.id),
    );

    if (seatIds.length === 0) {
      return {
        ...event,
        sectionPrices: event.sectionPrices.map((sectionPrice) => ({
          ...sectionPrice,
          section: {
            ...sectionPrice.section,
            seats: [],
          },
        })),
      };
    }

    const [bookingSeats, activeHolds] = await Promise.all([
      this.prisma.client.bookingSeat.findMany({
        where: {
          eventId,
          seatId: { in: seatIds },
          status: "ACTIVE",
          booking: {
            OR: [
              {
                status: {
                  in: ["CONFIRMED", "PARTIALLY_REFUNDED"],
                },
              },
              {
                status: "PENDING_PAYMENT",
                expiresAt: { gt: now },
              },
            ],
          },
        },
        select: {
          seatId: true,
          booking: {
            select: {
              status: true,
            },
          },
        },
      }),

      this.prisma.client.seatHold.findMany({
        where: {
          eventId,
          seatId: { in: seatIds },
          status: "ACTIVE",
          expiresAt: { gt: now },
        },
        select: {
          seatId: true,
        },
      }),
    ]);

    const soldSeatIds = new Set<string>();
    const heldSeatIds = new Set<string>();

    for (const bookingSeat of bookingSeats) {
      if (
        bookingSeat.booking.status === "CONFIRMED" ||
        bookingSeat.booking.status === "PARTIALLY_REFUNDED"
      ) {
        soldSeatIds.add(bookingSeat.seatId);
      } else if (bookingSeat.booking.status === "PENDING_PAYMENT") {
        heldSeatIds.add(bookingSeat.seatId);
      }
    }

    for (const hold of activeHolds) {
      heldSeatIds.add(hold.seatId);
    }

    const getAvailability = (seatId: string): SeatAvailability => {
      if (soldSeatIds.has(seatId)) {
        return "SOLD";
      }

      if (heldSeatIds.has(seatId)) {
        return "HELD";
      }

      return "AVAILABLE";
    };

    return {
      ...event,
      sectionPrices: event.sectionPrices.map((sectionPrice) => ({
        ...sectionPrice,
        section: {
          ...sectionPrice.section,
          seats: sectionPrice.section.seats.map((seat) => ({
            ...seat,
            availability: getAvailability(seat.id),
          })),
        },
      })),
    };
  }
}
