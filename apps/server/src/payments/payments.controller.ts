
import { env } from "@event-ticketing-platform/env/server";
import type { RawBodyRequest } from "@nestjs/common";
import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { PaymentsService } from "./payments.service";
import { verifyWebhookSignature } from "./webhook-signature";

const webhookSchema = z.object({
  event_id: z.string().min(1).max(255),
  type: z.enum(["payment.succeeded", "payment.failed"]),
  payment_ref: z.string().min(1).max(255),
  amount: z.number().int().nonnegative().safe(),
});

@Controller("webhooks")
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) { }

  @Post("payment")
  @HttpCode(200)
  async receivePaymentWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers("x-timestamp") timestamp: string | undefined,
    @Headers("x-signature") signature: string | undefined,
  ) {
    const rawBody = request.rawBody;

    if (!rawBody) {
      throw new BadRequestException("Raw request body is unavailable");
    }

    const valid = verifyWebhookSignature(
      rawBody,
      timestamp,
      signature,
      env.PAYMENT_WEBHOOK_SECRET,
    );

    if (!valid) {
      throw new UnauthorizedException(
        "Invalid webhook signature or timestamp",
      );
    }

    let parsedJson: unknown;

    try {
      parsedJson = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new BadRequestException("Invalid JSON webhook body");
    }

    const parsed = webhookSchema.safeParse(parsedJson);

    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid payment webhook payload",
        errors: parsed.error.flatten(),
      });
    }

    return this.paymentsService.processWebhook(parsed.data);
  }
}
