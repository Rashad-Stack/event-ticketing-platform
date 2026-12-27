
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

type DailyRevenueRow = {
  day: Date;
  revenuePoisha: bigint;
  bookingCount: bigint;
  refundedPoisha: bigint;
};

type OrganizerBookingsResult = {
  eventId: string;
  items: {
    id: string;
    status: string;
    customer: {
      email: string;
      name: string;
    };
    seatCount: number;
    subtotalPoisha: number;
    discountPoisha: number;
    feePoisha: number;
    vatPoisha: number;
    totalPoisha: number;
    createdAt: Date;
  }[];
  nextCursor: string | null;
  hasMore: boolean;
};
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) { }

  async getDailyRevenue(
    organizerId: string,
    eventId: string,
    from: string,
    to: string,
  ) {
    const event = await this.prisma.client.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerId: true },
    });

    if (!event) {
      throw new NotFoundException("Event not found");
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException("You do not own this event");
    }

    const rows = await this.prisma.client.$queryRaw<DailyRevenueRow[]>`
      WITH days AS (
        SELECT generate_series(
          ${from}::date,
          ${to}::date,
          interval '1 day'
        )::date AS day
      ),
      daily_bookings AS (
        SELECT
          (b."createdAt" AT TIME ZONE 'Asia/Dhaka')::date AS day,
          SUM(b."totalPoisha") AS revenue,
          COUNT(*) AS booking_count
        FROM "Booking" b
        INNER JOIN "Payment" p ON p."bookingId" = b.id
        INNER JOIN "Event" e ON e.id = b."eventId"
        WHERE e."organizerId" = ${organizerId}::uuid
          AND b."eventId" = ${eventId}::uuid
          AND p.status IN (
            'SUCCEEDED',
            'PARTIALLY_REFUNDED',
            'REFUND_PENDING',
            'REFUNDED'
          )
          AND (b."createdAt" AT TIME ZONE 'Asia/Dhaka')::date
              BETWEEN ${from}::date AND ${to}::date
        GROUP BY 1
      ),
      daily_refunds AS (
        SELECT
          (r."createdAt" AT TIME ZONE 'Asia/Dhaka')::date AS day,
          SUM(r."amountPoisha") AS refunded
        FROM "Refund" r
        INNER JOIN "Booking" b ON b.id = r."bookingId"
        INNER JOIN "Event" e ON e.id = b."eventId"
        WHERE e."organizerId" = ${organizerId}::uuid
          AND b."eventId" = ${eventId}::uuid
          AND r.status = 'SUCCEEDED'
          AND (r."createdAt" AT TIME ZONE 'Asia/Dhaka')::date
              BETWEEN ${from}::date AND ${to}::date
        GROUP BY 1
      )
      SELECT
        days.day AS day,
        COALESCE(daily_bookings.revenue, 0)::bigint AS "revenuePoisha",
        COALESCE(daily_bookings.booking_count, 0)::bigint AS "bookingCount",
        COALESCE(daily_refunds.refunded, 0)::bigint AS "refundedPoisha"
      FROM days
      LEFT JOIN daily_bookings ON daily_bookings.day = days.day
      LEFT JOIN daily_refunds ON daily_refunds.day = days.day
      ORDER BY days.day ASC
    `;

    return {
      eventId,
      timezone: "Asia/Dhaka",
      from,
      to,
      days: rows.map((row) => ({
        date: row.day.toISOString().slice(0, 10),
        revenuePoisha: Number(row.revenuePoisha),
        bookingCount: Number(row.bookingCount),
        refundedPoisha: Number(row.refundedPoisha),
      })),
    };
  }

  async getSectionOccupancy(organizerId: string, eventId: string) {
    const event = await this.prisma.client.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerId: true },
    });

    if (!event) {
      throw new NotFoundException("Event not found");
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException("You do not own this event");
    }

    const rows = await this.prisma.client.$queryRaw<
      {
        sectionId: string;
        sectionName: string;
        capacity: bigint;
        seatsSold: bigint;
      }[]
    >`
  WITH event_sections AS (
    SELECT
      vs.id AS "sectionId",
      vs.name AS "sectionName"
    FROM "EventSectionPricing" esp
    INNER JOIN "VenueSection" vs
      ON vs.id = esp."venueSectionId"
    WHERE esp."eventId" = ${eventId}::uuid
  ),
  capacities AS (
    SELECT
      s."venueSectionId" AS "sectionId",
      COUNT(*)::bigint AS capacity
    FROM event_sections es
    INNER JOIN "Seat" s
      ON s."venueSectionId" = es."sectionId"
    GROUP BY s."venueSectionId"
  ),
  sold AS (
    SELECT
      s."venueSectionId" AS "sectionId",
      COUNT(*)::bigint AS "seatsSold"
    FROM "BookingSeat" bs
    INNER JOIN "Booking" b
      ON b.id = bs."bookingId"
      AND b."eventId" = bs."eventId"
    INNER JOIN "Seat" s
      ON s.id = bs."seatId"
    INNER JOIN event_sections es
      ON es."sectionId" = s."venueSectionId"
    WHERE bs."eventId" = ${eventId}::uuid
      AND bs.status = 'ACTIVE'
      AND b.status IN ('CONFIRMED', 'PARTIALLY_REFUNDED')
    GROUP BY s."venueSectionId"
  )
  SELECT
    es."sectionId",
    es."sectionName",
    COALESCE(c.capacity, 0)::bigint AS capacity,
    COALESCE(s."seatsSold", 0)::bigint AS "seatsSold"
  FROM event_sections es
  LEFT JOIN capacities c
    ON c."sectionId" = es."sectionId"
  LEFT JOIN sold s
    ON s."sectionId" = es."sectionId"
  ORDER BY es."sectionName" ASC
`;


    const refunds = await this.prisma.client.$queryRaw<
      { sectionId: string; refundedPoisha: bigint }[]
    >`
  SELECT
    s."venueSectionId" AS "sectionId",
    COALESCE(SUM(ra."amountPoisha"), 0)::bigint
      AS "refundedPoisha"
  FROM "RefundAllocation" ra
  INNER JOIN "Refund" r
    ON r.id = ra."refundId"
  INNER JOIN "Booking" b
    ON b.id = r."bookingId"
  INNER JOIN "BookingSeat" bs
    ON bs.id = ra."bookingSeatId"
  INNER JOIN "Seat" s
    ON s.id = bs."seatId"
  WHERE b."eventId" = ${eventId}::uuid
    AND r.status = 'SUCCEEDED'
  GROUP BY s."venueSectionId"
`;


    const refundsBySection = new Map(
      refunds.map((refund) => [
        refund.sectionId,
        Number(refund.refundedPoisha),
      ]),
    );

    return {
      eventId,
      sections: rows.map((row) => {
        const capacity = Number(row.capacity);
        const seatsSold = Number(row.seatsSold);

        return {
          sectionId: row.sectionId,
          sectionName: row.sectionName,
          capacity,
          seatsSold,
          occupancyPercent:
            capacity === 0
              ? 0
              : Number(((seatsSold / capacity) * 100).toFixed(2)),
          refundedPoisha: refundsBySection.get(row.sectionId) ?? 0,
        };
      }),
    };
  }

  async getOrganizerBookings(
    organizerId: string,
    eventId: string,
    filters: {
      search?: string;
      status?: "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" |
      "EXPIRED" | "PARTIALLY_REFUNDED" | "REFUNDED";
      from?: Date;
      to?: Date;
      cursor?: string;
      limit: number;
    },
  ): Promise<OrganizerBookingsResult> {
    const event = await this.prisma.client.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerId: true },
    });

    if (!event) {
      throw new NotFoundException("Event not found");
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException("You do not own this event");
    }

    const bookings = await this.prisma.client.booking.findMany({
      where: {
        eventId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.from || filters.to
          ? {
            createdAt: {
              ...(filters.from ? { gte: filters.from } : {}),
              ...(filters.to ? { lte: filters.to } : {}),
            },
          }
          : {}),
        ...(filters.search
          ? {
            user: {
              email: {
                contains: filters.search,
                mode: "insensitive",
              },
            },
          }
          : {}),
      },
      take: filters.limit + 1,
      ...(filters.cursor
        ? {
          cursor: { id: filters.cursor },
          skip: 1,
        }
        : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        status: true,
        subtotalPoisha: true,
        discountPoisha: true,
        feePoisha: true,
        vatPoisha: true,
        totalPoisha: true,
        createdAt: true,
        user: {
          select: {
            email: true,
            name: true,
          },
        },
        _count: {
          select: {
            seats: true,
          },
        },
      },
    });

    const hasMore = bookings.length > filters.limit;
    const items = hasMore
      ? bookings.slice(0, filters.limit)
      : bookings;

    return {
      eventId,
      items: items.map((booking) => ({
        id: booking.id,
        status: booking.status,
        customer: booking.user,
        seatCount: booking._count.seats,
        subtotalPoisha: booking.subtotalPoisha,
        discountPoisha: booking.discountPoisha,
        feePoisha: booking.feePoisha,
        vatPoisha: booking.vatPoisha,
        totalPoisha: booking.totalPoisha,
        createdAt: booking.createdAt,
      })),
      nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null,
      hasMore,
    };
  }

}
