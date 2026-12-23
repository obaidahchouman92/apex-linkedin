// Laptop development only: API and worker in one process, with PGlite and no Redis.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createAi, DEFAULT_MODELS, openRouter, sampleAi } from "@apex/ai";
import { createAuth, memoryLimiter } from "@apex/auth";
import { createLogger } from "@apex/config";
import { publishDuePost } from "@apex/core";
import { pingDb } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { createPageFetcher, type EmailSender, folderStorage, type LinkedInConnector, mockLinkedIn, runHeavy } from "@apex/integrations";
import { buildApp } from "../apps/api/src/app.ts";
import { startWorkerMonitor } from "../apps/api/src/worker-monitor.ts";
import { HEARTBEAT_MS, startHeartbeat } from "../apps/worker/src/heartbeat.ts";
import { sweep } from "../apps/worker/src/sweep.ts";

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

// Nothing is sent. Open the newest file in .local/outbox to read the message.
const email: EmailSender = {
  send: async (message) =>
    writeFileSync(
      `.local/outbox/${Date.now()}.txt`,
      `To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`,
    ),
};
const alerts = { email, to: "alerts@example.com", appUrl: APP_URL };

// Without Redis, due posts go straight to the publisher instead of through the queue.
const publishing = { db, publishers: { mock: mockLinkedIn() } };
const enqueue = async (postId: string) => void (await publishDuePost(publishing, postId));
const stopHeartbeat = startHeartbeat(db, logger, HEARTBEAT_MS, () => sweep({ db, logger, enqueue, alerts }));
const stopMonitor = startWorkerMonitor({ db, ...alerts }, logger);
const auth = createAuth({
  db,
  appUrl: APP_URL,
  ...secrets,
  limiter: memoryLimiter(),
  logger,
  email,
});
// Sample answers by default. "npm run dev:live-ai" uses the key from .env and costs money.
const live = process.argv.includes("--live-ai");
if (live) process.loadEnvFile(".env");
const key = process.env.OPENROUTER_API_KEY;
if (live && !key) throw new Error("Add OPENROUTER_API_KEY to .env first.");
const drawSample = async () => {
  const points = ["This image is a placeholder.", "No AI was called."].map((text) => ({ value: "", heading: text, text: "" }));
  const spec = { kind: "infographic" as const, title: "Sample image", subtitle: "", points };
  return (await runHeavy({ type: "design", spec, author: "Laptop only" })).pages[0]!;
};
const ai = createAi({
  db,
  logger,
  provider: live && key ? openRouter(key) : sampleAi(drawSample),
  models: DEFAULT_MODELS,
  caps: { userUsd: 2, appUsd: 5 },
});
const files = { ai, storage: folderStorage(".local/files"), fetchPage: createPageFetcher() };

// Connects a made-up member without leaving the laptop. Real publishing stays off here.
const connector: LinkedInConnector = {
  authorizeUrl: (state) => `${APP_URL}/api/linkedin/callback?code=sample&state=${state}`,
  connect: async () => ({
    memberId: "sample",
    memberName: "Sample member (Mock)",
    scopes: "",
    expiresAt: new Date(Date.now() + 60 * 86_400_000),
    token: { ciphertext: "none", nonce: "none", keyVersion: 1 },
  }),
};

const app = await buildApp({ logger, db, auth, ...files, linkedIn: { connector }, appUrl: APP_URL, checks: { database: () => pingDb(db) } });
await app.listen({ host: "127.0.0.1", port: 4000 });

async function shutdown() {
  stopMonitor();
  await stopHeartbeat();
  await app.close();
  await close();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
