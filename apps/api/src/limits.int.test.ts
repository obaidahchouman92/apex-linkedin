import { redisLimiter } from "@apex/auth";
import { Redis } from "ioredis";
import { expect, it } from "vitest";

it("counts simultaneous requests correctly in real Redis", async () => {
  const url = process.env.TEST_REDIS_URL;
  if (!url) throw new Error("TEST_REDIS_URL is required");
  const redis = new Redis(url);
  try {
    const limiter = redisLimiter(redis);
    const key = `test:${crypto.randomUUID()}`;
    const results = await Promise.all(Array.from({ length: 20 }, () => limiter.consume(key, { window: 30, max: 5 })));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.find((r) => !r.allowed)?.retryAfter).toBeGreaterThan(0);
  } finally {
    redis.disconnect();
  }
});
