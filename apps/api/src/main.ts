import { createAi, DEFAULT_MODELS, openRouter } from "@apex/ai";
import { createAuth, redisLimiter } from "@apex/auth";
import { apiSchema, createLogger, loadConfig } from "@apex/config";
import { connect, pingDb } from "@apex/db";
import { bucketStorage, createPageFetcher, linkedInConnector, resendSender } from "@apex/integrations";
import { Redis } from "ioredis";
import { buildApp } from "./app.ts";
import { startWorkerMonitor } from "./worker-monitor.ts";

const config = loadConfig(apiSchema, process.env);
const logger = createLogger("api", config.LOG_LEVEL);
const { db, close } = connect(config.DATABASE_URL, (err) => logger.error({ err }, "database connection lost"));
// family 0 allows both IPv4 and IPv6 on Railway's private network.
const redis = new Redis(config.REDIS_URL, { family: 0, maxRetriesPerRequest: 1 });
redis.on("error", (err) => logger.error({ err }, "redis connection error"));

const appUrl = new URL(config.APP_URL).origin;
const email = resendSender(config.RESEND_API_KEY, config.EMAIL_FROM);
const auth = createAuth({
  db,
  appUrl,
  secret: config.AUTH_SECRET,
  recoveryCodeKey: config.RECOVERY_CODE_KEY,
  limiter: redisLimiter(redis),
  email,
  logger,
});

const ai = createAi({
  db,
  logger,
  provider: openRouter(config.OPENROUTER_API_KEY),
  caps: { userUsd: config.AI_DAILY_CAP_USER_USD, appUsd: config.AI_DAILY_CAP_APP_USD },
  models: {
    writing: config.AI_MODEL_WRITING ?? DEFAULT_MODELS.writing,
    light: config.AI_MODEL_LIGHT ?? DEFAULT_MODELS.light,
    image: config.AI_MODEL_IMAGE ?? DEFAULT_MODELS.image,
    transcription: config.AI_MODEL_TRANSCRIPTION ?? DEFAULT_MODELS.transcription,
  },
});
const storage = bucketStorage({
  endpoint: config.BUCKET_ENDPOINT,
  region: config.BUCKET_REGION,
  bucket: config.BUCKET_NAME,
  accessKeyId: config.BUCKET_ACCESS_KEY_ID,
  secretAccessKey: config.BUCKET_SECRET_ACCESS_KEY,
});

const { LINKEDIN_CLIENT_ID: clientId, LINKEDIN_CLIENT_SECRET: clientSecret, LINKEDIN_TOKEN_KEY: tokenKey } = config;
const linkedIn = {
  connector:
    clientId && clientSecret && tokenKey
      ? linkedInConnector({
          clientId,
          clientSecret,
          redirectUri: `${appUrl}/api/linkedin/callback`,
          tokenKey: { key: Buffer.from(tokenKey, "base64url"), version: config.LINKEDIN_TOKEN_KEY_VERSION },
          log: (details) => logger.warn(details, "linkedin connection problem"),
        })
      : undefined,
  realPublishing: { enabled: config.LINKEDIN_PUBLISHING_ENABLED, allowlist: config.LINKEDIN_PUBLISH_ALLOWLIST },
};

const app = await buildApp({
  linkedIn,
  ai,
  storage,
  fetchPage: createPageFetcher(),
  logger,
  db,
  auth,
  appUrl,
  redis,
  checks: {
    database: () => pingDb(db),
    redis: async () => void (await redis.ping()),
  },
});

const stopMonitor = startWorkerMonitor({ db, email, to: config.ALERT_EMAIL_TO, appUrl }, logger);

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  logger.info("api stopping");
  stopMonitor();
  await app.close();
  redis.disconnect();
  await close();
}
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());

await app.listen({ host: "::", port: config.PORT });
logger.info("api started");
