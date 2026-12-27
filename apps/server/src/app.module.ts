import { Module } from "@nestjs/common";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AuthModule } from "./auth/auth.module";
import { BookingsModule } from "./bookings/bookings.module";
import { PrismaModule } from "./database/prisma.module";
import { EventsModule } from "./events/events.module";
import { HoldsModule } from "./holds/holds.module";
import { OutboxModule } from "./outbox/outbox.module";
import { PaymentsModule } from "./payments/payments.module";
import { ReportsModule } from "./reports/reports.module";

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    EventsModule,
    HoldsModule,
    BookingsModule,
    OutboxModule,
    PaymentsModule,
    ReportsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }