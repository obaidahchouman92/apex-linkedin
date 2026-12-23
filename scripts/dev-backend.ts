// Laptop development only: API and worker in one process, with PGlite and no Redis.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createAuth, memoryLimiter } from "@apex/auth";
import { createLogger } from "@apex/config";
import { pingDb } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { buildApp } from "../apps/api/src/app.ts";
import { startHeartbeat } from "../apps/worker/src/heartbeat.ts";

const APP_URL = "http://localhost:3000";
mkdirSync(".local/outbox", { recursive: true });

// Random values made on this laptop. Git ignores the folder, and they are never used elsewhere.
const secretsFile = ".local/dev-secrets.json";
if (!existsSync(secretsFile)) {
  const value = () => randomBytes(32).toString("base64url");
  writeFileSync(secretsFile, JSON.stringify({ secret: value(), recoveryCodeKey: value() }));
}
const secrets = JSON.parse(readFileSync(secretsFile, "utf8")) as { secret: string; recoveryCodeKey: string };

const logger = createLogger("local");
const { db, close } = await openLocalDb(".local/pgdata");
const stopHeartbeat = startHeartbeat(db, logger);
const auth = createAuth({
  db,
  appUrl: APP_URL,
  ...secrets,
  limiter: memoryLimiter(),
  logger,
  // Nothing is sent. Open the newest file in .local/outbox to read the message.
  email: {
    send: async (email) =>
      writeFileSync(`.local/outbox/${Date.now()}.txt`, `To: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n`),
  },
});
const app = await buildApp({ logger, db, auth, appUrl: APP_URL, checks: { database: () => pingDb(db) } });
await app.listen({ host: "127.0.0.1", port: 4000 });

async function shutdown() {
  stopHeartbeat();
  await app.close();
  await close();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
