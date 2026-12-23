import { createServer } from "node:http";
import { createLogger, loadConfig, workerSchema } from "@apex/config";
import { connect, pingDb } from "@apex/db";
import { bucketStorage, type LinkedInPublisher, mockLinkedIn, officialLinkedIn, resendSender } from "@apex/integrations";
import { HEARTBEAT_MS, startHeartbeat } from "./heartbeat.ts";
import { startPublishQueue } from "./queue.ts";
import { sweep } from "./sweep.ts";

const config = loadConfig(workerSchema, process.env);
const logger = createLogger("worker", config.LOG_LEVEL);
const { db, close } = connect(config.DATABASE_URL, (err) => logger.error({ err }, "database connection lost"));

/** Exists only when real publishing is switched on. The settings check has already made sure that nothing is missing. */
function officialPublisher(): LinkedInPublisher | undefined {
  const { LINKEDIN_PUBLISHING_ENABLED: enabled, LINKEDIN_TOKEN_KEY: key, LINKEDIN_TOKEN_KEY_VERSION: version } = config;
  const { BUCKET_ENDPOINT: endpoint, BUCKET_REGION: region, BUCKET_NAME: bucket } = config;
  const { BUCKET_ACCESS_KEY_ID: accessKeyId, BUCKET_SECRET_ACCESS_KEY: secretAccessKey } = config;
  if (!enabled || !key || !endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) return undefined;
  return officialLinkedIn({
    storage: bucketStorage({ endpoint, region, bucket, accessKeyId, secretAccessKey }),
    tokenKey: { key: Buffer.from(key, "base64url"), version },
    log: (details) => logger.warn(details, "linkedin publishing problem"),
  });
}
const official = officialPublisher();
const publishing = {
  db,
  publishers: { mock: mockLinkedIn(), ...(official && { official }) },
  realPublishing: { enabled: config.LINKEDIN_PUBLISHING_ENABLED, allowlist: config.LINKEDIN_PUBLISH_ALLOWLIST },
};
const queue = startPublishQueue(config.REDIS_URL, publishing, logger);
const alerts = {
  email: resendSender(config.RESEND_API_KEY, config.EMAIL_FROM),
  to: config.ALERT_EMAIL_TO,
  appUrl: new URL(config.APP_URL).origin,
};
const stopHeartbeat = startHeartbeat(db, logger, HEARTBEAT_MS, () => sweep({ db, logger, enqueue: queue.enqueue, alerts }));

// Private endpoint, used only by Railway's deployment health check.
const server = createServer((_request, response) => {
  pingDb(db).then(
    () => response.writeHead(200).end("ok"),
    () => response.writeHead(503).end("unavailable"),
  );
}).listen(config.PORT, "::");

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  logger.info("worker stopping");
  await stopHeartbeat();
  await queue.close();
  await new Promise((resolve) => server.close(resolve));
  await close();
}
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());

logger.info({ realPublishing: official !== undefined }, "worker started");
