import { z } from "zod";

export const createSeatHoldSchema = z.object({
  eventId: z.string().uuid("Invalid event ID"),
  seatIds: z
    .array(z.string().uuid("Invalid seat ID"))
    .min(1, "Select at least one seat")
    .max(6, "You can hold a maximum of 6 seats")
    .refine(
      (seatIds) => new Set(seatIds).size === seatIds.length,
      "Duplicate seat IDs are not allowed",
    ),
});

export type CreateSeatHoldInput = z.infer<typeof createSeatHoldSchema>;
