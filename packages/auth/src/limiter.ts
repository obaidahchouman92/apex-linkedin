export type LimitRule = { window: number; max: number };
export type LimitResult = { allowed: boolean; retryAfter: number | null; count: number };

/** Counts one request in a fixed window, in a single atomic step. */
export interface Limiter {
  consume(key: string, rule: LimitRule): Promise<LimitResult>;
}

/** For tests and laptop development only. Counts are lost on restart. */
export function memoryLimiter(now: () => number = Date.now): Limiter {
  const windows = new Map<string, { count: number; endsAt: number }>();
  return {
    async consume(key, { window, max }) {
      const time = now();
      let entry = windows.get(key);
      if (!entry || entry.endsAt <= time) windows.set(key, (entry = { count: 0, endsAt: time + window * 1000 }));
      entry.count += 1;
      const allowed = entry.count <= max;
      return { allowed, retryAfter: allowed ? null : Math.ceil((entry.endsAt - time) / 1000), count: entry.count };
    },
  };
}

type RedisLike = { eval(script: string, keys: number, ...args: (string | number)[]): Promise<unknown> };

const SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('TTL', KEYS[1]) }`;

/** If Redis is down this throws, so sign-in fails closed instead of running without limits. */
export function redisLimiter(redis: RedisLike): Limiter {
  return {
    async consume(key, { window, max }) {
      const [count, ttl] = (await redis.eval(SCRIPT, 1, `limit:${key}`, window)) as [number, number];
      const allowed = count <= max;
      return { allowed, retryAfter: allowed ? null : Math.max(ttl, 1), count };
    },
  };
}
