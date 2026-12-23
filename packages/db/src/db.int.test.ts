import { expect, it } from "vitest";
import { connect, lastHeartbeat, recordHeartbeat, runMigrations } from "./index.ts";

it("migrates real PostgreSQL twice without error and stores a heartbeat", async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required");
  await runMigrations(url);
  await runMigrations(url);
  const { db, close } = connect(url, () => {});
  try {
    const at = new Date("2026-12-22T10:00:00Z");
    await recordHeartbeat(db, "int-test", at);
    expect(await lastHeartbeat(db, "int-test")).toEqual(at);
  } finally {
    await close();
  }
});
