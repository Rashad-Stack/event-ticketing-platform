import { Module } from "@nestjs/common";
import { EventsController } from "./events.controller";
import { EventsService } from "./events.service";
import { SeatMapGateway } from "./seat-map.gateway";

@Module({
  controllers: [EventsController],
  providers: [EventsService, SeatMapGateway],
  exports: [EventsService, SeatMapGateway],
})
export class EventsModule { }