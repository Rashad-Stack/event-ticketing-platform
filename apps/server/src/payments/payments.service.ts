
import { env } from "@event-ticketing-platform/env/server";
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHmac } from "node:crypto";
import { PrismaService } from "../database/prisma.service";
import { verifyWebhookSignature } from "./webhook-signature";

export type FakePaymentAction =
  | "SUCCEED"
  | "FAIL"
  | "SUCCEED_DUPLICATE"
  | "SUCCEED_LATE";

export type PaymentWebhookPayload = {
  event_id: string;
  type: "payment.succeeded" | "payment.failed";
  payment_ref: string;
  amount: number;
};

function matchesWebhookPayload(
  stored: unknown,
  incoming: PaymentWebhookPayload,
): boolean {
  if (typeof stored !== "object" || stored === null) {
    return false;
  }

  const value = stored as Record<string, unknown>;

  return (
    value.event_id === incoming.event_id &&
    value.type === incoming.type &&
    value.payment_ref === incoming.payment_ref &&
    value.amount === incoming.amount
  );
}

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) { }

  async processWebhook(
    payload: PaymentWebhookPayload,
    availabilityAt: Date = new Date(),
  ) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // Check whether this gateway event has already been received.
        const existingEvent = await tx.paymentWebhookEvent.findUnique({
          where: { providerEventId: payload.event_id },
        });

        if (existingEvent) {
          if (!matchesWebhookPayload(existingEvent.payload, payload)) {
            throw new ConflictException(
              "Webhook event ID was already used with a different payload",
            );
          }

          return {
            received: true,
            processed: existingEvent.processedAt !== null,
            duplicate: true,
          };
        }

        let payment = await tx.payment.findUnique({
          where: { providerRef: payload.payment_ref },
          include: {
            booking: {
              include: {
                seats: true,
              },
            },
          },
        });

        // Persist authenticated webhooks even when their payment is unknown.
        if (!payment) {
          await tx.paymentWebhookEvent.create({
            data: {
              providerEventId: payload.event_id,
              eventType: payload.type,
              payload: {
                ...payload,
                processingError: "Payment reference not found",
              },
              processedAt: new Date(),
            },
          });

          return {
            received: true,
            processed: false,
            reason: "Payment reference not found",
          };
        }

        // Serialize payment confirmation against holds and other confirmations.
        await tx.$queryRaw`
          SELECT id
          FROM "Event"
          WHERE id = ${payment.booking.eventId}::uuid
          FOR UPDATE
        `;

        // Re-read payment AFTER acquiring the event lock.
        const lockedPayment = await tx.payment.findUnique({
          where: { providerRef: payload.payment_ref },
          include: {
            booking: {
              include: {
                seats: true,
              },
            },
          },
        });

        if (!lockedPayment) {
          throw new Error("Payment disappeared while acquiring event lock");
        }

        payment = lockedPayment;

        // Persist the authenticated event before processing it.
        await tx.paymentWebhookEvent.create({
          data: {
            paymentId: payment.id,
            providerEventId: payload.event_id,
            eventType: payload.type,
            payload,
          },
        });

        const now = new Date();
        const amountPoisha = payload.amount * 100;

        // Verify the webhook amount against the stored payment amount.
        if (
          !Number.isSafeInteger(amountPoisha) ||
          amountPoisha !== payment.amountPoisha
        ) {
          await tx.paymentWebhookEvent.update({
            where: { providerEventId: payload.event_id },
            data: {
              payload: {
                ...payload,
                processingError: "Webhook amount does not match payment amount",
                expectedAmountPoisha: payment.amountPoisha,
                receivedAmountPoisha: amountPoisha,
              },
              processedAt: now,
            },
          });

          return {
            received: true,
            processed: false,
            reason: "Payment amount mismatch",
          };
        }

        // A successful payment is final. Later failed events cannot downgrade it.
        if (payment.status === "SUCCEEDED") {
          await tx.paymentWebhookEvent.update({
            where: { providerEventId: payload.event_id },
            data: { processedAt: now },
          });

          return {
            received: true,
            processed: true,
            duplicateSuccess: true,
          };
        }

        // A previously failed or refunded payment cannot be resurrected.
        if (
          payment.status === "FAILED" ||
          payment.status === "REFUND_PENDING" ||
          payment.status === "PARTIALLY_REFUNDED" ||
          payment.status === "REFUNDED"
        ) {
          await tx.paymentWebhookEvent.update({
            where: { providerEventId: payload.event_id },
            data: { processedAt: now },
          });

          return {
            received: true,
            processed: false,
            reason: "Payment is already in a terminal state",
          };
        }

        // Handle failed payment events.
        if (payload.type === "payment.failed") {
          if (payment.booking.status === "PENDING_PAYMENT") {
            await tx.booking.update({
              where: { id: payment.bookingId },
              data: { status: "EXPIRED" },
            });
          }

          await tx.payment.update({
            where: { id: payment.id },
            data: { status: "FAILED" },
          });

          await tx.paymentWebhookEvent.update({
            where: { providerEventId: payload.event_id },
            data: { processedAt: now },
          });

          return {
            received: true,
            processed: true,
            status: "FAILED",
          };
        }

        // Only pending or expired bookings may be confirmed.
        if (
          payment.booking.status !== "PENDING_PAYMENT" &&
          payment.booking.status !== "EXPIRED"
        ) {
          await tx.paymentWebhookEvent.update({
            where: { providerEventId: payload.event_id },
            data: {
              payload: {
                ...payload,
                processingError: `Booking cannot accept payment in state ${payment.booking.status}`,
              },
              processedAt: now,
            },
          });

          return {
            received: true,
            processed: false,
            reason: "Booking is not awaiting payment",
          };
        }

        const bookingSeatIds = payment.booking.seats.map(
          (seat) => seat.seatId,
        );

        // A late payment may confirm only if every seat is still available.
        const otherBookings = await tx.bookingSeat.findMany({
          where: {
            eventId: payment.booking.eventId,
            seatId: { in: bookingSeatIds },
            bookingId: { not: payment.bookingId },
            booking: {
              OR: [
                {
                  status: {
                    in: ["CONFIRMED", "PARTIALLY_REFUNDED"],
                  },
                },
                {
                  status: "PENDING_PAYMENT",
                  expiresAt: { gt: availabilityAt },
                },
              ],
            },
          },
          select: { seatId: true },
        });

        const otherHolds = await tx.seatHold.findMany({
          where: {
            eventId: payment.booking.eventId,
            seatId: { in: bookingSeatIds },
            status: "ACTIVE",
            expiresAt: { gt: availabilityAt },
          },
          select: { seatId: true },
        });

        const unavailable = new Set([
          ...otherBookings.map((seat) => seat.seatId),
          ...otherHolds.map((hold) => hold.seatId),
        ]);

        const unavailableSeatIds = bookingSeatIds.filter((id) =>
          unavailable.has(id),
        );

        if (unavailableSeatIds.length > 0) {
          // Never reclaim seats that now belong to another customer.
          await tx.booking.update({
            where: { id: payment.bookingId },
            data: { status: "EXPIRED" },
          });

          await tx.payment.update({
            where: { id: payment.id },
            data: { status: "REFUND_PENDING" },
          });

          await tx.refund.create({
            data: {
              bookingId: payment.bookingId,
              paymentId: payment.id,
              amountPoisha: payment.amountPoisha,
              reason: `Late payment: seats unavailable (${unavailableSeatIds.join(", ")})`,
              status: "PENDING",
            },
          });

          await tx.outboxEvent.create({
            data: {
              eventType: "LATE_PAYMENT_REFUND_REQUESTED",
              aggregateId: payment.bookingId,
              payload: {
                bookingId: payment.bookingId,
                paymentId: payment.id,
                amountPoisha: payment.amountPoisha,
              },
            },
          });

          await tx.paymentWebhookEvent.update({
            where: { providerEventId: payload.event_id },
            data: { processedAt: now },
          });

          return {
            received: true,
            processed: true,
            status: "REFUND_PENDING",
            unavailableSeatIds,
          };
        }

        // Confirm the payment and booking atomically.
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: "SUCCEEDED" },
        });

        await tx.booking.update({
          where: { id: payment.bookingId },
          data: { status: "CONFIRMED" },
        });

        // Ticket issuance is handled asynchronously by the outbox worker.
        await tx.outboxEvent.create({
          data: {
            eventType: "BOOKING_PAYMENT_SUCCEEDED",
            aggregateId: payment.bookingId,
            payload: {
              bookingId: payment.bookingId,
              paymentId: payment.id,
            },
          },
        });

        await tx.paymentWebhookEvent.update({
          where: { providerEventId: payload.event_id },
          data: { processedAt: now },
        });

        return {
          received: true,
          processed: true,
          status: "SUCCEEDED",
        };
      });
    } catch (error) {
      // Handle concurrent delivery of the same gateway event.
      const existing =
        await this.prisma.client.paymentWebhookEvent.findUnique({
          where: { providerEventId: payload.event_id },
          select: {
            payload: true,
            processedAt: true,
          },
        });

      if (existing) {
        if (!matchesWebhookPayload(existing.payload, payload)) {
          throw new ConflictException(
            "Webhook event ID was already used with a different payload",
          );
        }

        return {
          received: true,
          processed: existing.processedAt !== null,
          duplicate: true,
        };
      }

      throw error;
    }
  }

  /**
   * Server-side fake gateway.
   * It creates a signed webhook and sends it through the same verification
   * and processing logic used by an external payment provider.
   */
  async simulateFakePayment(
    userId: string,
    bookingId: string,
    action: FakePaymentAction,
  ) {
    const payment = await this.prisma.client.payment.findFirst({
      where: {
        bookingId,
        booking: { userId },
      },
      select: {
        providerRef: true,
        amountPoisha: true,
      },
    });

    // Do not reveal whether another customer's booking exists.
    if (!payment?.providerRef) {
      throw new NotFoundException("Booking or payment not found");
    }

    const amount = payment.amountPoisha / 100;

    if (!Number.isSafeInteger(amount)) {
      throw new ConflictException("Payment amount is not a whole BDT amount");
    }

    const payload: PaymentWebhookPayload = {
      event_id: `fake_${bookingId}_${action.toLowerCase()}`,
      type: action === "FAIL" ? "payment.failed" : "payment.succeeded",
      payment_ref: payment.providerRef,
      amount,
    };

    // Sign the exact raw JSON body, just as a gateway would.
    const rawBody = Buffer.from(JSON.stringify(payload), "utf8");
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", env.PAYMENT_WEBHOOK_SECRET)
      .update(`${timestamp}.`)
      .update(rawBody)
      .digest("hex");

    if (
      !verifyWebhookSignature(
        rawBody,
        timestamp,
        signature,
        env.PAYMENT_WEBHOOK_SECRET,
      )
    ) {
      throw new Error("Internal fake gateway signature verification failed");
    }

    // Simulate nine minutes passing without sleeping or changing the real clock.
    // Only availability checks use this simulated time.
    const availabilityAt =
      action === "SUCCEED_LATE"
        ? new Date(Date.now() + 9 * 60 * 1000)
        : new Date();

    const deliveries = action === "SUCCEED_DUPLICATE" ? 3 : 1;
    const results = [];

    for (let attempt = 0; attempt < deliveries; attempt += 1) {
      results.push(
        await this.processWebhook(payload, availabilityAt),
      );
    }

    return {
      action,
      deliveries,
      result: results[results.length - 1],
      attempts: results,
    };
  }

}
