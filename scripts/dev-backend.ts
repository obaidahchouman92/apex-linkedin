// Laptop development only: API and worker in one process, with PGlite and no Redis.
import { mkdirSync } from "node:fs";
import { createLogger } from "@apex/config";
import { pingDb } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { buildApp } from "../apps/api/src/app.ts";
import { startHeartbeat } from "../apps/worker/src/heartbeat.ts";

mkdirSync(".local", { recursive: true });
const logger = createLogger("local");
const { db, close } = await openLocalDb(".local/pgdata");
const stopHeartbeat = startHeartbeat(db, logger);
const app = buildApp({ logger, checks: { database: () => pingDb(db) } });
await app.listen({ host: "127.0.0.1", port: 4000 });

async function shutdown() {
  stopHeartbeat();
  await app.close();
  await close();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
