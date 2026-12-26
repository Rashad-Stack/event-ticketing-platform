import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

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

    return event;
  }
}