
import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import type { AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { ReportsService } from "./reports.service";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(
  (value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value;
  },
  "Date must be a valid YYYY-MM-DD date",
);

const bookingStatusSchema = z.enum([
  "PENDING_PAYMENT",
  "CONFIRMED",
  "CANCELLED",
  "EXPIRED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
]);

const bookingListQuerySchema = z.object({
  search: z.string().trim().min(1).max(254).optional(),
  status: bookingStatusSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

@Controller("organizer/reports")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("ORGANIZER")
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) { }

  @Get(":eventId/daily-revenue")
  getDailyRevenue(
    @Req() request: AuthenticatedRequest,
    @Param("eventId", new ParseUUIDPipe()) eventId: string,
    @Query("from") from: string,
    @Query("to") to: string,
  ) {
    const parsedFrom = dateSchema.safeParse(from);
    const parsedTo = dateSchema.safeParse(to);

    if (!parsedFrom.success || !parsedTo.success) {
      throw new BadRequestException(
        "Both from and to must be valid YYYY-MM-DD dates",
      );
    }

    if (parsedFrom.data > parsedTo.data) {
      throw new BadRequestException("'from' must not be after 'to'");
    }

    const start = new Date(`${parsedFrom.data}T00:00:00.000Z`);
    const end = new Date(`${parsedTo.data}T00:00:00.000Z`);

    const days =
      (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000) + 1;

    if (days > 366) {
      throw new BadRequestException("Date range cannot exceed 366 days");
    }

    return this.reportsService.getDailyRevenue(
      request.user.id,
      eventId,
      parsedFrom.data,
      parsedTo.data,
    );
  }

  @Get(":eventId/section-occupancy")
  getSectionOccupancy(
    @Req() request: AuthenticatedRequest,
    @Param("eventId", new ParseUUIDPipe()) eventId: string,
  ) {
    return this.reportsService.getSectionOccupancy(
      request.user.id,
      eventId,
    );
  }

  @Get(":eventId/bookings")
  getOrganizerBookings(
    @Req() request: AuthenticatedRequest,
    @Param("eventId", new ParseUUIDPipe()) eventId: string,
    @Query() query: Record<string, string | undefined>,
  ) {
    const parsed = bookingListQuerySchema.safeParse(query);

    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const filters = parsed.data;

    if (filters.from && filters.to && filters.from > filters.to) {
      throw new BadRequestException("'from' must not be after 'to'");
    }

    if (filters.from && filters.to) {
      const start = new Date(`${filters.from}T00:00:00.000Z`);
      const end = new Date(`${filters.to}T00:00:00.000Z`);

      const days =
        (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000) + 1;

      if (days > 366) {
        throw new BadRequestException("Date range cannot exceed 366 days");
      }
    }

    const from = filters.from
      ? new Date(`${filters.from}T00:00:00.000+06:00`)
      : undefined;

    const to = filters.to
      ? new Date(
        new Date(`${filters.to}T00:00:00.000+06:00`).getTime() +
        24 * 60 * 60 * 1000 -
        1,
      )
      : undefined;

    return this.reportsService.getOrganizerBookings(
      request.user.id,
      eventId,
      {
        search: filters.search,
        status: filters.status,
        from,
        to,
        cursor: filters.cursor,
        limit: filters.limit,
      },
    );
  }
}
