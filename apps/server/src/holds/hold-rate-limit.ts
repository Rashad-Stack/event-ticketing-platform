import { HttpException, HttpStatus } from "@nestjs/common";
import { redis } from "../lib/cache";

const WINDOW_SECONDS = 60;
const MAX_REQUESTS = 10;

const INCREMENT_SCRIPT = `
  local count = redis.call("INCR", KEYS[1])
if count == 1 then
redis.call("EXPIRE", KEYS[1], ARGV[1])
end
  local ttl = redis.call("TTL", KEYS[1])
return { count, ttl }
  `;

export async function enforceHoldRateLimit(userId: string): Promise<void> {
  const result = (await redis.eval(
    INCREMENT_SCRIPT,
    1,
    `rate - limit: holds:${userId} `,
    WINDOW_SECONDS,
  )) as [number, number];

  const [count, ttl] = result;

  if (count > MAX_REQUESTS) {
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message: "Too many hold requests. Please try again shortly.",
        retryAfterSeconds: Math.max(ttl, 1),
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
