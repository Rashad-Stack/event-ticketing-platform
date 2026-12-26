import type {
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../database/prisma.service";

const POLL_INTERVAL_MS = 1_000;
const BATCH_SIZE = 10;

@Injectable()
export class OutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private processing = false;

  constructor(private readonly prisma: PrismaService) { }

  onModuleInit() {
    void this.processPendingEvents();

    this.timer = setInterval(() => {
      void this.processPendingEvents();
    }, POLL_INTERVAL_MS);

    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async processPendingEvents(): Promise<number> {
    if (this.processing) return 0;

    this.processing = true;

    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const events = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "OutboxEvent"
          WHERE "eventType" = 'BOOKING_PAYMENT_SUCCEEDED'
            AND "processedAt" IS NULL
            AND "availableAt" <= NOW()
          ORDER BY "createdAt" ASC
          LIMIT ${BATCH_SIZE}
          FOR UPDATE SKIP LOCKED
        `;

        for (const event of events) {
          const outboxEvent = await tx.outboxEvent.findUnique({
            where: { id: event.id },
          });

          if (!outboxEvent) continue;

          const booking = await tx.booking.findUnique({
            where: { id: outboxEvent.aggregateId },
            include: { seats: true },
          });

          if (!booking || booking.status !== "CONFIRMED") {
            throw new Error(
              `Cannot issue tickets: booking ${outboxEvent.aggregateId} is not confirmed`,
            );
          }

          const successfulPayment = await tx.payment.findFirst({
            where: {
              bookingId: booking.id,
              status: "SUCCEEDED",
            },
            select: { id: true },
          });

          if (!successfulPayment) {
            throw new Error(
              `Cannot issue tickets: booking ${booking.id} has no successful payment`,
            );
          }

          await tx.ticket.createMany({
            data: booking.seats.map((seat) => ({
              bookingSeatId: seat.id,
              eventId: booking.eventId,
              code: `TKT-${randomUUID()}`,
            })),
            skipDuplicates: true,
          });

          await tx.outboxEvent.update({
            where: { id: event.id },
            data: {
              attempts: { increment: 1 },
              processedAt: new Date(),
            },
          });

          this.logger.log(
            `Processed ticket issuance for booking ${booking.id}`,
          );
        }

        return events.length;
      });
    } catch (error) {
      this.logger.error(
        "Outbox processing failed",
        error instanceof Error ? error.stack : String(error),
      );
      return 0;
    } finally {
      this.processing = false;
    }
  }
}
