
import {
  createSeatHoldSchema,
  type CreateSeatHoldInput,
} from "@event-ticketing-platform/validation";
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { ZodValidationPipe } from "../common/pipes";
import { enforceHoldRateLimit } from "./hold-rate-limit";
import { HoldsService } from "./holds.service";

@Controller("holds")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("CUSTOMER")
export class HoldsController {
  constructor(private readonly holdsService: HoldsService) { }

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(createSeatHoldSchema))
    body: CreateSeatHoldInput,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException(
        "Idempotency-Key header is required",
      );
    }

    if (idempotencyKey.length > 255) {
      throw new BadRequestException(
        "Idempotency-Key must not exceed 255 characters",
      );
    }

    const userId = request.user.id;

    return enforceHoldRateLimit(userId).then(() =>
      this.holdsService.createHold(
        userId,
        body.eventId,
        body.seatIds,
        idempotencyKey.trim(),
      ),
    );
  }
}
