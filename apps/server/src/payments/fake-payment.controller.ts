import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import type { AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PaymentsService } from "./payments.service";

const fakePaymentSchema = z.object({
  bookingId: z.string().uuid(),
  action: z.enum([
    "SUCCEED",
    "FAIL",
    "SUCCEED_DUPLICATE",
    "SUCCEED_LATE",
  ]),
});

@Controller("payments")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("CUSTOMER")
export class FakePaymentController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post("fake")
  simulate(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    const parsed = fakePaymentSchema.safeParse(body);

    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.paymentsService.simulateFakePayment(
      request.user.id,
      parsed.data.bookingId,
      parsed.data.action,
    );
  }
}
