import { createServer } from "node:http";
import { createLogger, loadConfig, workerSchema } from "@apex/config";
import { connect, pingDb } from "@apex/db";
import { mockLinkedIn, resendSender } from "@apex/integrations";
import { HEARTBEAT_MS, startHeartbeat } from "./heartbeat.ts";
import { startPublishQueue } from "./queue.ts";
import { sweep } from "./sweep.ts";

const config = loadConfig(workerSchema, process.env);
const logger = createLogger("worker", config.LOG_LEVEL);
const { db, close } = connect(config.DATABASE_URL, (err) => logger.error({ err }, "database connection lost"));

// Only the mock is available. Real publishing arrives with the LinkedIn connection.
const queue = startPublishQueue(config.REDIS_URL, { db, publishers: { mock: mockLinkedIn() } }, logger);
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

logger.info("worker started");
