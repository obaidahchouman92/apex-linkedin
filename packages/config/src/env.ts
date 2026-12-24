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

/** Everything is optional, and real publishing is off unless somebody switches it on. */
const linkedIn = {
  LINKEDIN_PUBLISHING_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  /** Email addresses of the app accounts that may publish for real, separated by commas. A single * means every confirmed account. */
  LINKEDIN_PUBLISH_ALLOWLIST: z
    .string()
    .default("")
    .transform((value) => value.split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean)),
  /** 32 random bytes, written in base64url. */
  LINKEDIN_TOKEN_KEY: z.base64url().refine((value) => Buffer.from(value, "base64url").length === 32).optional(),
  /** Goes up when the key is replaced. Users then connect again. */
  LINKEDIN_TOKEN_KEY_VERSION: z.coerce.number().int().min(1).default(1),
};
const linkedInApp = {
  LINKEDIN_CLIENT_ID: z.string().min(5).optional(),
  LINKEDIN_CLIENT_SECRET: z.string().min(10).optional(),
};

/** Half a configuration must not start. */
function requireAll(env: Record<string, unknown>, names: string[], context: z.RefinementCtx) {
  for (const name of names) {
    const value = env[name];
    if (value === undefined || (Array.isArray(value) && value.length === 0)) context.addIssue({ code: "custom", path: [name] });
  }
}
const CONNECT_SETTINGS = ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LINKEDIN_TOKEN_KEY"];

export const apiSchema = z
  .object({ ...base, ...data, ...email, ...auth, ...ai, ...bucket, ...linkedIn, ...linkedInApp })
  .superRefine((env, context) => {
    const started = env.LINKEDIN_CLIENT_ID !== undefined || env.LINKEDIN_CLIENT_SECRET !== undefined;
    if (started || env.LINKEDIN_PUBLISHING_ENABLED) requireAll(env, CONNECT_SETTINGS, context);
    if (env.LINKEDIN_PUBLISHING_ENABLED) requireAll(env, ["LINKEDIN_PUBLISH_ALLOWLIST"], context);
  });
/** The worker needs the token key and the files only for real publishing. */
export const workerSchema = z
  .object({ ...base, ...data, ...email, ...z.object(bucket).partial().shape, ...linkedIn })
  .superRefine((env, context) => {
    if (!env.LINKEDIN_PUBLISHING_ENABLED) return;
    requireAll(env, ["LINKEDIN_TOKEN_KEY", "LINKEDIN_PUBLISH_ALLOWLIST", ...Object.keys(bucket)], context);
  });
export const migrateSchema = z.object({ DATABASE_URL: data.DATABASE_URL });
/** Creates or resets the shared demo account. */
export const demoSchema = z.object({ DATABASE_URL: data.DATABASE_URL, DEMO_PASSWORD: z.string().min(12).max(128), ...bucket });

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
