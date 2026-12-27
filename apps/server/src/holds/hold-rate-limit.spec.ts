import { HttpException } from "@nestjs/common";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { redis } from "../lib/cache";
import { enforceHoldRateLimit } from "./hold-rate-limit";

describe("Hold rate limit", () => {
  const userId = `rate-limit-test-${crypto.randomUUID()}`;
  const key = `rate-limit:holds:${userId}`;

  beforeEach(async () => {
    await redis.del(key);
  });

  afterAll(async () => {
    await redis.del(key);
  });

  it("allows 10 requests and rejects the 11th with HTTP 429", async () => {
    for (let i = 0; i < 10; i++) {
      await expect(enforceHoldRateLimit(userId)).resolves.toBeUndefined();
    }

    try {
      await enforceHoldRateLimit(userId);
      throw new Error("Expected the 11th request to be rejected");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(429);
    }
  });
});