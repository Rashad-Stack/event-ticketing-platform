import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards
} from "@nestjs/common";
import { z } from "zod";
import type { AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { BookingsService } from "./bookings.service";
import type { BookingDetailResult } from "./bookings.types";

const createBookingSchema = z.object({
  holdId: z.string().uuid(),
  coupon: z.string().trim().min(1).max(50).optional(),
});

const cancelBookingSchema = z.object({
  seatIds: z.array(z.string().uuid()).min(1).max(6),
}).refine(
  (value) => new Set(value.seatIds).size === value.seatIds.length,
  { message: "Duplicate seat IDs are not allowed" },
);

@Controller("bookings")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("CUSTOMER")
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) { }

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException("Idempotency-Key header is required");
    }

    if (idempotencyKey.length > 200) {
      throw new BadRequestException(
        "Idempotency-Key must not exceed 200 characters",
      );
    }

    const parsed = createBookingSchema.safeParse(body);

    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.bookingsService.createBooking(
      request.user.id,
      parsed.data.holdId,
      parsed.data.coupon ?? null,
      idempotencyKey.trim(),
    );
  }

  @Get()
  async getMyBookings(
    @Req() request: AuthenticatedRequest,
    @Query("cursor") cursor?: string,
    @Query("limit") limit?: string,
  ) {
    const parsedLimit = limit === undefined ? 10 : Number(limit);

    if (
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > 50
    ) {
      throw new BadRequestException("Limit must be between 1 and 50");
    }

    if (
      cursor !== undefined &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor)
    ) {
      throw new BadRequestException("Invalid cursor");
    }

    return this.bookingsService.getCustomerBookings(request.user.id, {
      cursor,
      limit: parsedLimit,
    });
  }

  @Get(":bookingId")
  async getBooking(
    @Req() request: AuthenticatedRequest,
    @Param("bookingId") bookingId: string,
  ): Promise<BookingDetailResult> {
    if (!z.string().uuid().safeParse(bookingId).success) {
      throw new BadRequestException("Invalid booking ID");
    }

    return this.bookingsService.getBooking(
      request.user.id,
      bookingId,
    );
  }

  @Patch(":bookingId/cancel")
  cancel(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
    @Param("bookingId") bookingId: string,
  ) {
    if (!z.string().uuid().safeParse(bookingId).success) {
      throw new BadRequestException("Invalid booking ID");
    }

    const parsed = cancelBookingSchema.safeParse(body);

    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.bookingsService.cancelSeats(
      request.user.id,
      bookingId,
      parsed.data.seatIds,
    );
  }
}