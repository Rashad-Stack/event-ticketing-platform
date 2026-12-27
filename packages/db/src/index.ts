import { env } from "@event-ticketing-platform/env/server";
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../prisma/generated/client";

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

const prisma = new PrismaClient({
  adapter,
  ...(process.env.NODE_ENV === "test"
    ? {
      log: [{ emit: "event", level: "query" }] as const,
    }
    : {}),
});

export default prisma;