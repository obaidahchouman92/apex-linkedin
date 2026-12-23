import { createLogger } from "@apex/config";
import { lastHeartbeat } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { expect, it, vi } from "vitest";
import { startHeartbeat, WORKER_SERVICE } from "./heartbeat.ts";

it("records a heartbeat as soon as the worker starts", async () => {
  const { db, close } = await openLocalDb();
  const stop = startHeartbeat(db, createLogger("test", "error"), 60_000);
  try {
    await vi.waitFor(async () => expect(await lastHeartbeat(db, WORKER_SERVICE)).toBeInstanceOf(Date));
  } finally {
    stop();
    await close();
  }
}, 30_000);
