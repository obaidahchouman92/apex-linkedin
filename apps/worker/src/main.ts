import { createServer } from "node:http";
import { createLogger, loadConfig, workerSchema } from "@apex/config";
import { connect, pingDb } from "@apex/db";
import { startHeartbeat } from "./heartbeat.ts";

const config = loadConfig(workerSchema, process.env);
const logger = createLogger("worker", config.LOG_LEVEL);
const { db, close } = connect(config.DATABASE_URL, (err) => logger.error({ err }, "database connection lost"));

const stopHeartbeat = startHeartbeat(db, logger);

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
  stopHeartbeat();
  await new Promise((resolve) => server.close(resolve));
  await close();
}
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());

logger.info("worker started");
