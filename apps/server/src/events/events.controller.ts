import { Controller, Get, Param, ParseUUIDPipe } from "@nestjs/common";
import { EventsService } from "./events.service";

import {
  Req,
  UseGuards
} from "@nestjs/common";

import type { AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";

@Controller()
export class EventsController {
  constructor(private readonly eventsService: EventsService) { }

  @Get("events")
  findAll() {
    return this.eventsService.findPublishedEvents();
  }

  @Get("events/:eventId")
  findOne(@Param("eventId", new ParseUUIDPipe()) eventId: string) {
    return this.eventsService.findEventById(eventId);
  }

  @Get("organizer/events")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("ORGANIZER")
  findOrganizerEvents(@Req() request: AuthenticatedRequest) {
    return this.eventsService.findOrganizerEvents(request.user.id);
  }
}