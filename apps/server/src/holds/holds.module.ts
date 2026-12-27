import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { EventsModule } from "../events/events.module";
import { HoldsController } from "./holds.controller";
import { HoldsService } from "./holds.service";

@Module({
  imports: [AuthModule, EventsModule],
  controllers: [HoldsController],
  providers: [HoldsService],
})
export class HoldsModule { }