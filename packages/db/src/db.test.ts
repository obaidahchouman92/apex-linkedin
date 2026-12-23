import { afterAll, beforeAll, expect, it } from "vitest";
import type { DbHandle } from "./index.ts";
import { lastHeartbeat, pingDb, recordHeartbeat } from "./index.ts";
import { openLocalDb } from "./local.ts";

let handle: DbHandle;
beforeAll(async () => void (handle = await openLocalDb()), 30_000);
afterAll(() => handle.close());

it("applies the committed migrations to an empty database", async () => {
  await expect(pingDb(handle.db)).resolves.toBeUndefined();
});

it("keeps one heartbeat per service and moves it forward", async () => {
  expect(await lastHeartbeat(handle.db, "worker")).toBeNull();
  await recordHeartbeat(handle.db, "worker", new Date("2026-12-22T10:00:00Z"));
  await recordHeartbeat(handle.db, "worker", new Date("2026-12-22T10:00:30Z"));
  expect(await lastHeartbeat(handle.db, "worker")).toEqual(new Date("2026-12-22T10:00:30Z"));
});
