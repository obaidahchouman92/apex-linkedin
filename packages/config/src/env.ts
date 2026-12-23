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

/** The API sends account emails, and both services send alerts. */
const email = {
  /** Public address of the web app, with no path. */
  APP_URL: z.url({ protocol: /^https$/ }).refine((value) => new URL(value).pathname === "/"),
  RESEND_API_KEY: z.string().min(10),
  EMAIL_FROM: z.string().min(5),
  ALERT_EMAIL_TO: z.email(),
};

const model = z.string().regex(/^[\w.-]+\/[\w.:-]+$/);
const dollars = z.coerce.number().positive().max(1000);

/** AI and private files. */
const ai = {
  OPENROUTER_API_KEY: z.string().min(10),
  AI_DAILY_CAP_USER_USD: dollars.default(2),
  AI_DAILY_CAP_APP_USD: dollars.default(5),
  AI_MODEL_WRITING: model.optional(),
  AI_MODEL_LIGHT: model.optional(),
  AI_MODEL_IMAGE: model.optional(),
  AI_MODEL_TRANSCRIPTION: model.optional(),
};
const bucket = {
  BUCKET_ENDPOINT: z.url({ protocol: /^https$/ }),
  BUCKET_REGION: z.string().min(1),
  BUCKET_NAME: z.string().min(3),
  BUCKET_ACCESS_KEY_ID: z.string().min(8),
  BUCKET_SECRET_ACCESS_KEY: z.string().min(8),
};

/** Only the API needs these. */
const auth = {
  AUTH_SECRET: z.string().min(32),
  RECOVERY_CODE_KEY: z.string().min(32),
};

export const apiSchema = z.object({ ...base, ...data, ...email, ...auth, ...ai, ...bucket });
export const workerSchema = z.object({ ...base, ...data, ...email });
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
