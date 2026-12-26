import {
  ConflictException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import {
  DEFAULT_PROMOTIONS,
  price_booking,
} from "../pricing/pricing.service";
import type { PricingSeat } from "../pricing/pricing.types";
import type { CreateBookingResult } from "./bookings.types";

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) { }

  async createBooking(
    userId: string,
    holdId: string,
    coupon: string | null,
    idempotencyKey: string,
  ): Promise<CreateBookingResult> {
    const bookingKey = `${userId}:${idempotencyKey}`;

    return this.prisma.client.$transaction(async (tx) => {
      // An existing booking makes this request idempotent.
      const existing = await tx.booking.findUnique({
        where: { idempotencyKey: bookingKey },
        include: {
          seats: true,
          payments: { orderBy: { createdAt: "asc" }, take: 1 },
        },
      });

      if (existing) {
        if (existing.userId !== userId) {
          throw new ConflictException("Idempotency key already used");
        }

        const payment = existing.payments[0];

        if (!payment) {
          throw new ConflictException(
            "Existing booking has no payment record",
          );
        }

        const originalHold = await tx.seatHoldRequest.findFirst({
          where: {
            userId,
            groupId: holdId,
          },
        });

        if (!originalHold || originalHold.eventId !== existing.eventId) {
          throw new ConflictException(
            "Idempotency key was already used for another booking",
          );
        }

        return {
          bookingId: existing.id,
          paymentId: payment.id,
          providerRef: payment.providerRef ?? `FAKE-${existing.id}`,
          status: existing.status,
          paymentStatus: payment.status,
          subtotalPoisha: existing.subtotalPoisha,
          discountPoisha: existing.discountPoisha,
          feePoisha: existing.feePoisha,
          vatPoisha: existing.vatPoisha,
          totalPoisha: existing.totalPoisha,
          currency: existing.currency,
          expiresAt: originalHold.expiresAt,
          idempotent: true,
          seats: existing.seats.map((seat) => ({
            seatId: seat.seatId,
            basePricePoisha: seat.basePricePoisha,
            discountPoisha: seat.discountPoisha,
            finalPricePoisha: seat.finalPricePoisha,
          })),
        };
      }

      // Find the hold request before taking the event lock.
      const holdRequest = await tx.seatHoldRequest.findFirst({
        where: {
          groupId: holdId,
          userId,
        },
      });

      if (!holdRequest) {
        throw new NotFoundException("Seat hold not found");
      }

      // Use the same event-level lock as HoldsService.
      await tx.$queryRaw`
        SELECT id
        FROM "Event"
        WHERE id = ${holdRequest.eventId}::uuid
        FOR UPDATE
      `;

      // Recheck after acquiring the event lock.
      // Another request with the same key may have committed while we waited.
      const concurrentBooking = await tx.booking.findUnique({
        where: { idempotencyKey: bookingKey },
        include: {
          seats: true,
          payments: { orderBy: { createdAt: "asc" }, take: 1 },
        },
      });

      if (concurrentBooking) {
        const payment = concurrentBooking.payments[0];

        const existingSeatIds = concurrentBooking.seats
          .map((seat) => seat.seatId)
          .sort();

        const requestedSeatIds = [...holdRequest.seatIds].sort();

        if (
          concurrentBooking.userId !== userId ||
          concurrentBooking.eventId !== holdRequest.eventId ||
          !payment ||
          existingSeatIds.length !== requestedSeatIds.length ||
          existingSeatIds.some((id, index) => id !== requestedSeatIds[index])
        ) {
          throw new ConflictException(
            "Idempotency key was already used for a different booking",
          );
        }

        return {
          bookingId: concurrentBooking.id,
          paymentId: payment.id,
          providerRef: payment.providerRef ?? `FAKE-${concurrentBooking.id}`,
          status: concurrentBooking.status,
          paymentStatus: payment.status,
          subtotalPoisha: concurrentBooking.subtotalPoisha,
          discountPoisha: concurrentBooking.discountPoisha,
          feePoisha: concurrentBooking.feePoisha,
          vatPoisha: concurrentBooking.vatPoisha,
          totalPoisha: concurrentBooking.totalPoisha,
          currency: concurrentBooking.currency,
          expiresAt: holdRequest.expiresAt,
          idempotent: true,
          seats: concurrentBooking.seats.map((seat) => ({
            seatId: seat.seatId,
            basePricePoisha: seat.basePricePoisha,
            discountPoisha: seat.discountPoisha,
            finalPricePoisha: seat.finalPricePoisha,
          })),
        };
      }

      const now = new Date();

      const event = await tx.event.findFirst({
        where: {
          id: holdRequest.eventId,
          status: "PUBLISHED",
        },
        select: {
          id: true,
          startsAt: true,
          sectionPrices: {
            select: {
              venueSectionId: true,
              pricePoisha: true,
              section: {
                select: {
                  code: true,
                  seats: {
                    select: {
                      id: true,
                      row: true,
                      number: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      if (!event) {
        throw new NotFoundException("Published event not found");
      }

      if (holdRequest.expiresAt <= now) {
        throw new ConflictException("Your seat hold has expired");
      }

      const holds = await tx.seatHold.findMany({
        where: {
          groupId: holdId,
          userId,
          eventId: event.id,
          status: "ACTIVE",
          expiresAt: { gt: now },
        },
        include: {
          seat: {
            include: {
              section: true,
            },
          },
        },
      });

      const requestedSeatIds = [...holdRequest.seatIds].sort();
      const heldSeatIds = holds.map((hold) => hold.seatId).sort();

      if (
        requestedSeatIds.length !== heldSeatIds.length ||
        requestedSeatIds.some((id, index) => id !== heldSeatIds[index])
      ) {
        throw new ConflictException(
          "The complete seat hold is no longer active",
        );
      }

      // A second availability check protects against stale or inconsistent data.
      const alreadyBooked = await tx.bookingSeat.findMany({
        where: {
          eventId: event.id,
          seatId: { in: requestedSeatIds },
          booking: {
            status: {
              in: ["PENDING_PAYMENT", "CONFIRMED", "PARTIALLY_REFUNDED"],
            },
          },
        },
        select: { seatId: true },
      });

      if (alreadyBooked.length > 0) {
        throw new ConflictException({
          message: "Some held seats are no longer available",
          unavailableSeatIds: alreadyBooked.map((item) => item.seatId),
        });
      }

      const priceBySection = new Map(
        event.sectionPrices.map((item) => [
          item.venueSectionId,
          item.pricePoisha,
        ]),
      );

      const pricingSeats: PricingSeat[] = holds.map((hold) => {
        const pricePoisha = priceBySection.get(hold.seat.venueSectionId);

        if (pricePoisha === undefined) {
          throw new ConflictException(
            "A held seat has no event section price",
          );
        }

        return {
          seatId: hold.seatId,
          sectionCode: hold.seat.section.code,
          row: hold.seat.row,
          number: hold.seat.number,
          pricePoisha,
        };
      });

      const pricing = price_booking(
        pricingSeats,
        DEFAULT_PROMOTIONS,
        coupon,
        holdRequest.createdAt,
      );

      const booking = await tx.booking.create({
        data: {
          eventId: event.id,
          userId,
          status: "PENDING_PAYMENT",
          idempotencyKey: bookingKey,
          subtotalPoisha: pricing.subtotalPoisha,
          discountPoisha: pricing.bookingDiscountPoisha,
          feePoisha: pricing.feePoisha,
          vatPoisha: pricing.vatPoisha,
          totalPoisha: pricing.payablePoisha,
          currency: "BDT",
          expiresAt: holdRequest.expiresAt,
          seats: {
            create: pricing.seatAllocations.map((allocation) => ({
              eventId: event.id,
              seatId: allocation.seatId,
              basePricePoisha: allocation.basePricePoisha,
              discountPoisha:
                allocation.earlyBirdDiscountPoisha +
                allocation.bookingDiscountPoisha,
              finalPricePoisha: allocation.finalPricePoisha,
            })),
          },
        },
        include: { seats: true },
      });

      const payment = await tx.payment.create({
        data: {
          bookingId: booking.id,
          provider: "FAKE_GATEWAY",
          providerRef: `FAKE-${booking.id}`,
          idempotencyKey: `payment:${booking.id}`,
          amountPoisha: pricing.payablePoisha,
          currency: "BDT",
          status: "INITIATED",
        },
      });

      // Convert every seat hold as one atomic operation.
      const converted = await tx.seatHold.updateMany({
        where: {
          groupId: holdId,
          userId,
          status: "ACTIVE",
          expiresAt: { gt: now },
        },
        data: { status: "CONVERTED" },
      });

      if (converted.count !== requestedSeatIds.length) {
        throw new ConflictException(
          "The seat hold changed while creating the booking",
        );
      }

      await tx.outboxEvent.create({
        data: {
          eventType: "BOOKING_PAYMENT_CREATED",
          aggregateId: booking.id, payload: {
            bookingId: booking.id,
            paymentId: payment.id,
          },
        },
      });

      return {
        bookingId: booking.id,
        paymentId: payment.id,
        providerRef: payment.providerRef ?? `FAKE-${booking.id}`, status: booking.status,
        paymentStatus: payment.status,
        subtotalPoisha: booking.subtotalPoisha,
        discountPoisha: booking.discountPoisha,
        feePoisha: booking.feePoisha,
        vatPoisha: booking.vatPoisha,
        totalPoisha: booking.totalPoisha,
        currency: booking.currency,
        expiresAt: holdRequest.expiresAt,
        idempotent: false,
        seats: booking.seats.map((seat) => ({
          seatId: seat.seatId,
          basePricePoisha: seat.basePricePoisha,
          discountPoisha: seat.discountPoisha,
          finalPricePoisha: seat.finalPricePoisha,
        })),
      };
    });
  }
}