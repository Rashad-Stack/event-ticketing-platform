
import { Module } from "@nestjs/common";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AuthModule } from "./auth/auth.module";
import { PrismaModule } from "./database/prisma.module";
import { EventsModule } from "./events/events.module";
import { HoldsModule } from "./holds/holds.module";

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    EventsModule,
    HoldsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }
