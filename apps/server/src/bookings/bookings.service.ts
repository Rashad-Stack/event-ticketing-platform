import {
  ConflictException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import {
  DEFAULT_PROMOTIONS,
  calculateSeatRefund,
  price_booking,
} from "../pricing/pricing.service";
import type { PricingSeat } from "../pricing/pricing.types";
import type {
  BookingDetailResult,
  CreateBookingResult,
  CustomerBookingsResult,
} from "./bookings.types";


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

  async getBooking(userId: string, bookingId: string): Promise<BookingDetailResult> {
    const booking = await this.prisma.client.booking.findFirst({
      where: {
        id: bookingId,
        userId,
      },
      include: {
        seats: true,
        payments: {
          select: {
            status: true,
            amountPoisha: true,
            currency: true,
            providerRef: true,
          },
        },
        event: {
          select: {
            id: true,
            name: true,
            startsAt: true,
            timezone: true,
          },
        },
      },
    });

    if (!booking) {
      throw new NotFoundException("Booking not found");
    }

    return booking;
  }

  async getCustomerBookings(
    userId: string,
    filters: { cursor?: string; limit: number },
  ): Promise<CustomerBookingsResult> {
    const bookings = await this.prisma.client.booking.findMany({
      where: { userId },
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
        eventId: true,
        status: true,
        subtotalPoisha: true,
        discountPoisha: true,
        feePoisha: true,
        vatPoisha: true,
        totalPoisha: true,
        currency: true,
        expiresAt: true,
        createdAt: true,
        event: {
          select: {
            name: true,
            startsAt: true,
            timezone: true,
          },
        },
        payments: {
          select: {
            status: true,
            amountPoisha: true,
            currency: true,
          },
        },
        seats: {
          select: {
            id: true,
            seatId: true,
            status: true,
            finalPricePoisha: true,
            seat: {
              select: {
                label: true,
                row: true,
                number: true,
                section: {
                  select: {
                    name: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const hasMore = bookings.length > filters.limit;
    const items = hasMore
      ? bookings.slice(0, filters.limit)
      : bookings;

    return {
      items,
      nextCursor: hasMore
        ? items[items.length - 1]?.id ?? null
        : null,
      hasMore,
    };
  }

  async cancelSeats(
    userId: string,
    bookingId: string,
    seatIds: string[],
  ) {
    if (seatIds.length === 0 || new Set(seatIds).size !== seatIds.length) {
      throw new ConflictException("Select unique seats to cancel");
    }

    return this.prisma.client.$transaction(async (tx) => {
      const booking = await tx.booking.findFirst({
        where: { id: bookingId, userId },
        include: {
          seats: true,
          payments: true,
          event: { select: { startsAt: true } },
        },
      });

      if (!booking) {
        throw new NotFoundException("Booking not found");
      }

      await tx.$queryRaw`
      SELECT id FROM "Event"
      WHERE id = ${booking.eventId}::uuid
      FOR UPDATE
    `;

      const lockedBooking = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: {
          seats: true,
          payments: true,
          event: { select: { startsAt: true } },
        },
      });

      if (lockedBooking.status !== "CONFIRMED" &&
        lockedBooking.status !== "PARTIALLY_REFUNDED") {
        throw new ConflictException("Booking cannot be cancelled");
      }

      const selectedSeats = lockedBooking.seats.filter(
        (seat) => seatIds.includes(seat.seatId) && seat.status === "ACTIVE",
      );

      if (selectedSeats.length !== seatIds.length) {
        throw new ConflictException(
          "One or more selected seats are unavailable for cancellation",
        );
      }

      const now = new Date();
      const payment = lockedBooking.payments.find(
        (item) => item.status === "SUCCEEDED" ||
          item.status === "PARTIALLY_REFUNDED",
      );

      if (!payment) {
        throw new ConflictException("No refundable payment was found");
      }

      const refunds = selectedSeats.map((seat) => ({
        seatId: seat.seatId,
        ...calculateSeatRefund(
          seat.finalPricePoisha,
          lockedBooking.event.startsAt,
          now,
        ),
      }));

      const totalRefundPoisha = refunds.reduce(
        (sum, refund) => sum + refund.refundPoisha,
        0,
      );

      const refundedSeatIds = selectedSeats.map((seat) => seat.id);

      await tx.bookingSeat.updateMany({
        where: {
          id: { in: refundedSeatIds },
          status: "ACTIVE",
        },
        data: { status: "REFUNDED" },
      });

      await tx.ticket.deleteMany({
        where: { bookingSeatId: { in: refundedSeatIds } },
      });


      if (totalRefundPoisha > 0) {
        const refund = await tx.refund.create({
          data: {
            bookingId,
            paymentId: payment.id,
            amountPoisha: totalRefundPoisha,
            reason: "Customer seat cancellation",
            status: "PENDING",
          },
        });

        await tx.refundAllocation.createMany({
          data: refunds
            .filter((item) => item.refundPoisha > 0)
            .map((item) => {
              const bookingSeat = selectedSeats.find(
                (seat) => seat.seatId === item.seatId,
              );

              if (!bookingSeat) {
                throw new ConflictException(
                  "Could not find booking seat for refund allocation",
                );
              }

              return {
                refundId: refund.id,
                bookingSeatId: bookingSeat.id,
                amountPoisha: item.refundPoisha,
              };
            }),
        });
      }


      const remainingActiveSeats = await tx.bookingSeat.count({
        where: { bookingId, status: "ACTIVE" },
      });

      const totalRefunds = await tx.refund.aggregate({
        where: { bookingId },
        _sum: { amountPoisha: true },
      });

      const hasRefund = (totalRefunds._sum.amountPoisha ?? 0) > 0;

      const nextBookingStatus =
        remainingActiveSeats === 0
          ? "CANCELLED"
          : "PARTIALLY_REFUNDED";

      await tx.booking.update({
        where: { id: bookingId },
        data: { status: nextBookingStatus },
      });

      if (hasRefund) {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status:
              remainingActiveSeats === 0
                ? "REFUND_PENDING"
                : "PARTIALLY_REFUNDED",
          },
        });
      }

      return {
        bookingId,
        status: nextBookingStatus,
        totalRefundPoisha,
        refunds,
      };
    });
  }
}