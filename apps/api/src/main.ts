import { createAuth, redisLimiter } from "@apex/auth";
import { apiSchema, createLogger, loadConfig } from "@apex/config";
import { connect, pingDb } from "@apex/db";
import { resendSender } from "@apex/integrations";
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

const app = await buildApp({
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
