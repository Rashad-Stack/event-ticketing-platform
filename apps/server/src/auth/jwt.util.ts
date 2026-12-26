import { env } from "@event-ticketing-platform/env/server";
import { UnauthorizedException } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";

export type UserRole = "CUSTOMER" | "ORGANIZER" | "ADMIN";

export interface JwtPayload {
  sub: string;
  role: UserRole;
  iat: number;
  exp: number;
}

function sign(input: string): string {
  return createHmac("sha256", env.JWT_SECRET)
    .update(input)
    .digest("base64url");
}

export function createAccessToken(
  userId: string,
  role: UserRole,
): string {
  const now = Math.floor(Date.now() / 1000);

  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");

  const payload: JwtPayload = {
    sub: userId,
    role,
    iat: now,
    exp: now + 60 * 60,
  };

  const encodedPayload = Buffer.from(
    JSON.stringify(payload),
  ).toString("base64url");

  const input = `${header}.${encodedPayload}`;

  return `${input}.${sign(input)}`;
}

export function verifyAccessToken(token: string): JwtPayload {
  try {
    const parts = token.split(".");

    if (parts.length !== 3) {
      throw new Error("Invalid token");
    }

    const header = parts[0];
    const payload = parts[1];
    const signature = parts[2];

    if (!header || !payload || !signature) {
      throw new Error("Invalid token segments");
    }

    const decodedHeader: unknown = JSON.parse(
      Buffer.from(header, "base64url").toString("utf8"),
    );

    if (
      typeof decodedHeader !== "object" ||
      decodedHeader === null ||
      !("alg" in decodedHeader) ||
      decodedHeader.alg !== "HS256" ||
      !("typ" in decodedHeader) ||
      decodedHeader.typ !== "JWT"
    ) {
      throw new Error("Invalid algorithm");
    }

    const expectedSignature = Buffer.from(
      sign(`${header}.${payload}`),
      "base64url",
    );

    const actualSignature = Buffer.from(signature, "base64url");

    if (
      expectedSignature.length !== actualSignature.length ||
      !timingSafeEqual(expectedSignature, actualSignature)
    ) {
      throw new Error("Invalid signature");
    }

    const decoded: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );

    if (typeof decoded !== "object" || decoded === null) {
      throw new Error("Invalid payload");
    }

    const data = decoded as Record<string, unknown>;

    if (
      typeof data.sub !== "string" ||
      typeof data.exp !== "number" ||
      !Number.isFinite(data.exp) ||
      data.exp <= Math.floor(Date.now() / 1000) ||
      typeof data.role !== "string" ||
      !["CUSTOMER", "ORGANIZER", "ADMIN"].includes(data.role)
    ) {
      throw new Error("Invalid or expired token");
    }

    return {
      sub: data.sub,
      role: data.role as UserRole,
      iat: typeof data.iat === "number" ? data.iat : 0,
      exp: data.exp,
    };
  } catch {
    throw new UnauthorizedException("Invalid or expired access token");
  }
}