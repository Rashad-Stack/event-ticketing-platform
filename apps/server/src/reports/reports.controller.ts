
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
}
