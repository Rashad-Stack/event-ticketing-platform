import { Controller, Get, Param, ParseUUIDPipe } from "@nestjs/common";
import { EventsService } from "./events.service";

@Controller("events")
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  findAll() {
    return this.eventsService.findPublishedEvents();
  }

  @Get(":eventId")
  findOne(@Param("eventId", new ParseUUIDPipe()) eventId: string) {
    return this.eventsService.findEventById(eventId);
  }
}