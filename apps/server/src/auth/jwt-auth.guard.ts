import type { CanActivate, ExecutionContext } from "@nestjs/common";
import {
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";

import type { JwtPayload } from "./jwt.util";
import { verifyAccessToken } from "./jwt.util";

export interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    role: JwtPayload["role"];
  };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    const authorization = request.headers.authorization;

    if (!authorization?.startsWith("Bearer ")) {
      throw new UnauthorizedException("Authentication required");
    }

    const token = authorization.slice(7).trim();

    if (!token) {
      throw new UnauthorizedException("Authentication required");
    }

    const payload = verifyAccessToken(token);

    request.user = {
      id: payload.sub,
      role: payload.role,
    };

    return true;
  }
}