
import type {
  LoginInput,
  RegisterInput,
} from "@event-ticketing-platform/validation";
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import type { UserRole } from "./jwt.util";
import { createAccessToken } from "./jwt.util";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async register(body: RegisterInput): Promise<AuthResponse> {
    const name = body.name.trim();
    const email = body.email.trim().toLowerCase();
    const password = body.password;

    const existing = await this.prisma.client.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException("Email is already registered");
    }

    const passwordHash = await Bun.password.hash(password, {
      algorithm: "argon2id",
    });

    try {
      const user = await this.prisma.client.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: "CUSTOMER",
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      });

      return {
        accessToken: createAccessToken(user.id, user.role),
        user,
      };
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Email is already registered");
      }

      throw error;
    }
  }

  async login(body: LoginInput): Promise<AuthResponse> {
    const email = body.email.trim().toLowerCase();
    const password = body.password;

    const user = await this.prisma.client.user.findUnique({
      where: { email },
    });

    if (
      !user ||
      !(await Bun.password.verify(password, user.passwordHash))
    ) {
      throw new UnauthorizedException("Invalid email or password");
    }

    return {
      accessToken: createAccessToken(user.id, user.role),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    };
  }
}
