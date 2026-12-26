import { loginSchema, registerSchema } from "@event-ticketing-platform/validation";
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
} from "@nestjs/common";
import { ZodValidationPipe } from "../common/pipes";
import type { AuthResponse } from "./auth.service";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("register")
  register(
    @Body(new ZodValidationPipe(registerSchema))
    body: Parameters<AuthService["register"]>[0],
  ): Promise<AuthResponse> {
    return this.authService.register(body);
  }

@Post("login")
@HttpCode(HttpStatus.OK)
login(
  @Body(new ZodValidationPipe(loginSchema))
  body: Parameters<AuthService["login"]>[0],
): Promise<AuthResponse> {
  return this.authService.login(body);
}
}