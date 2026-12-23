import { z } from "zod";

const base = {
  APP_ENV: z.enum(["local", "development", "production"]),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  PORT: z.coerce.number().int().min(1).max(65535),
};

const data = {
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
};

export const apiSchema = z.object({ ...base, ...data });
export const workerSchema = z.object({ ...base, ...data });
export const migrateSchema = z.object({ DATABASE_URL: data.DATABASE_URL });

/** Lists only variable names. Values must never appear in an error or a log. */
export class ConfigError extends Error {
  constructor(readonly variables: string[]) {
    super(`Missing or invalid environment variables: ${variables.join(", ")}`);
    this.name = "ConfigError";
  }
}

export function loadConfig<T extends z.ZodObject>(schema: T, env: Record<string, string | undefined>): z.infer<T> {
  // An empty variable counts as missing.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const result = schema.safeParse(present);
  if (!result.success) {
    throw new ConfigError([...new Set(result.error.issues.map((issue) => String(issue.path[0])))]);
  }
  return result.data;
}
