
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
      SELECT
        vs.id AS "sectionId",
        vs.name AS "sectionName",
        COUNT(DISTINCT s.id)::bigint AS capacity,
        COUNT(DISTINCT bs.id) FILTER (
          WHERE bs.status = 'ACTIVE'
            AND b.status IN ('CONFIRMED', 'PARTIALLY_REFUNDED')
        )::bigint AS "seatsSold"
      FROM "EventSectionPricing" esp
      INNER JOIN "VenueSection" vs
        ON vs.id = esp."venueSectionId"
      LEFT JOIN "Seat" s
        ON s."venueSectionId" = vs.id
      LEFT JOIN "BookingSeat" bs
        ON bs."seatId" = s.id
        AND bs."eventId" = esp."eventId"
      LEFT JOIN "Booking" b
        ON b.id = bs."bookingId"
      WHERE esp."eventId" = ${eventId}::uuid
      GROUP BY vs.id, vs.name
      ORDER BY vs.name ASC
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

}
