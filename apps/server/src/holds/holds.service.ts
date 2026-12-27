import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../database/prisma.service";
import { SeatMapGateway } from "../events/seat-map.gateway";

const HOLD_DURATION_MS = 8 * 60 * 1000;

type HoldViolation = {
  ruleId: string;
  seatIds: string[];
  message: string;
};

type HoldRecord = {
  id: string;
  seatId: string;
  status: string;
  expiresAt: Date;
};

type CreateHoldResult = {
  holdId: string;
  eventId: string;
  seatIds: string[];
  expiresAt: Date;
  holds: HoldRecord[];
  idempotent: boolean;
};

@Injectable()
export class HoldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly seatMapGateway: SeatMapGateway,
  ) { }

  async createHold(
    userId: string,
    eventId: string,
    requestedSeatIds: string[],
    idempotencyKey: string,
  ): Promise<CreateHoldResult> {
    const seatIds = [...requestedSeatIds].sort();
    const requestHash = createHash("sha256")
      .update(JSON.stringify({ eventId, seatIds }))
      .digest("hex");

    try {
      const result = await this.prisma.client.$transaction(async (tx) => {
        // Serialize all hold requests for this event.
        await tx.$queryRaw`
          SELECT id
          FROM "Event"
          WHERE id = ${eventId}::uuid
          FOR UPDATE
        `;

        // Calculate time only after acquiring the event lock.
        const now = new Date();
        const expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);

        // Idempotent retry: return the original result.
        const existingRequest = await tx.seatHoldRequest.findUnique({
          where: {
            userId_idempotencyKey: {
              userId,
              idempotencyKey,
            },
          },
        });

        if (existingRequest) {
          if (existingRequest.requestHash !== requestHash) {
            throw new ConflictException(
              "This idempotency key was already used with a different request",
            );
          }

          const existingHolds = await tx.seatHold.findMany({
            where: { groupId: existingRequest.groupId },
            select: {
              id: true,
              seatId: true,
              status: true,
              expiresAt: true,
            },
          });

          return {
            holdId: existingRequest.groupId,
            eventId: existingRequest.eventId,
            seatIds: existingRequest.seatIds,
            expiresAt: existingRequest.expiresAt,
            holds: existingHolds,
            idempotent: true,
          };
        }

        const event = await tx.event.findFirst({
          where: {
            id: eventId,
            status: "PUBLISHED",
          },
          select: {
            id: true,
            sectionPrices: {
              select: {
                section: {
                  select: {
                    id: true,
                    name: true,
                    seats: {
                      select: {
                        id: true,
                        row: true,
                        number: true,
                        label: true,
                      },
                      orderBy: { number: "asc" },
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

        const allSeats = event.sectionPrices.flatMap((pricing) =>
          pricing.section.seats.map((seat) => ({
            ...seat,
            sectionId: pricing.section.id,
            sectionName: pricing.section.name,
          })),
        );

        const seatMap = new Map(allSeats.map((seat) => [seat.id, seat]));

        const invalidSeatIds = seatIds.filter((id) => !seatMap.has(id));

        if (invalidSeatIds.length > 0) {
          throw new UnprocessableEntityException({
            message: "Some seats do not belong to this event",
            invalidSeatIds,
          });
        }

        // Confirmed bookings always reserve seats.
        // Pending-payment bookings reserve seats only until their expiry.
        const bookedSeats = await tx.bookingSeat.findMany({
          where: {
            eventId,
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

        // Expired holds are ignored immediately, even if no worker runs.
        const activeHolds = await tx.seatHold.findMany({
          where: {
            eventId,
            status: "ACTIVE",
            expiresAt: { gt: now },
          },
          select: { seatId: true },
        });

        const takenBefore = new Set([
          ...bookedSeats.map((seat) => seat.seatId),
          ...activeHolds.map((hold) => hold.seatId),
        ]);

        const unavailableSeatIds = seatIds.filter((id) =>
          takenBefore.has(id),
        );

        if (unavailableSeatIds.length > 0) {
          throw new ConflictException({
            message: "Some selected seats are no longer available",
            unavailableSeatIds,
          });
        }

        const selectedSet = new Set(seatIds);
        const takenAfter = new Set([...takenBefore, ...seatIds]);

        // Group seats by section and row.
        const rows = new Map<string, typeof allSeats>();

        for (const seat of allSeats) {
          const key = `${seat.sectionId}:${seat.row}`;
          const rowSeats = rows.get(key) ?? [];
          rowSeats.push(seat);
          rows.set(key, rowSeats);
        }

        const violations: HoldViolation[] = [];

        for (const rowSeats of rows.values()) {
          rowSeats.sort((a, b) => a.number - b.number);

          for (let i = 0; i < rowSeats.length; i++) {
            const seat = rowSeats[i]!;

            // Only detect newly-created lonely seats.
            if (takenBefore.has(seat.id) || takenAfter.has(seat.id)) {
              continue;
            }

            const left = rowSeats[i - 1];
            const right = rowSeats[i + 1];

            const leftBlockedBefore = !left || takenBefore.has(left.id);
            const rightBlockedBefore = !right || takenBefore.has(right.id);

            // This seat was already lonely before this request.
            if (leftBlockedBefore && rightBlockedBefore) {
              continue;
            }

            const leftBlockedAfter = !left || takenAfter.has(left.id);
            const rightBlockedAfter = !right || takenAfter.has(right.id);

            if (leftBlockedAfter && rightBlockedAfter) {
              const causingSeatIds = [
                left && selectedSet.has(left.id) ? left.id : null,
                right && selectedSet.has(right.id) ? right.id : null,
              ].filter((id): id is string => id !== null);

              violations.push({
                ruleId: "NO_LONELY_SEAT",
                seatIds: [seat.id, ...causingSeatIds],
                message: `Selecting these seats would leave seat ${seat.label} isolated.`,
              });
            }
          }
        }

        if (violations.length > 0) {
          throw new ConflictException({
            message: "Your selection violates the lonely-seat rule",
            violations,
          });
        }

        const groupId = crypto.randomUUID();

        await tx.seatHoldRequest.create({
          data: {
            userId,
            eventId,
            idempotencyKey,
            requestHash,
            seatIds,
            groupId,
            expiresAt,
          },
        });

        await tx.seatHold.createMany({
          data: seatIds.map((seatId) => ({
            eventId,
            seatId,
            userId,
            groupId,
            status: "ACTIVE",
            expiresAt,
          })),
        });

        const holds = await tx.seatHold.findMany({
          where: { groupId },
          select: {
            id: true,
            seatId: true,
            status: true,
            expiresAt: true,
          },
        });

        return {
          holdId: groupId,
          eventId,
          seatIds,
          expiresAt,
          holds,
          idempotent: false,
        };
      });


      if (!result.idempotent) {
        this.seatMapGateway.publishSeatMapChanged(
          result.eventId,
          result.seatIds,
        );
      }

      return result;
    } catch (error) {
      // A key reused concurrently on another event can hit the unique index.
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        const existingRequest =
          await this.prisma.client.seatHoldRequest.findUnique({
            where: {
              userId_idempotencyKey: {
                userId,
                idempotencyKey,
              },
            },
          });

        if (existingRequest?.requestHash === requestHash) {
          const holds = await this.prisma.client.seatHold.findMany({
            where: { groupId: existingRequest.groupId },
          });

          return {
            holdId: existingRequest.groupId,
            eventId: existingRequest.eventId,
            seatIds: existingRequest.seatIds,
            expiresAt: existingRequest.expiresAt,
            holds,
            idempotent: true,
          };
        }
      }

      throw error;
    }
  }
}
