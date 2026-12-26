import { Module } from "@nestjs/common";
import { FakePaymentController } from "./fake-payment.controller";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";

@Module({
  controllers: [PaymentsController, FakePaymentController],
  providers: [PaymentsService],
})
export class PaymentsModule {}
