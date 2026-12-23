import { aiBudget, connect, runMigrations, schema } from "@apex/db";
import { afterAll, beforeAll, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL ?? "";
const { db, close } = connect(url, () => {});
beforeAll(async () => {
  if (!url) throw new Error("TEST_DATABASE_URL is required");
  await runMigrations(url);
}, 30_000);
afterAll(() => close());

it("holds the user cap and the app cap when real connections compete", async () => {
  const users = [crypto.randomUUID(), crypto.randomUUID()];
  await db.insert(schema.user).values(users.map((id) => ({ id, name: "T", email: `${id}@example.com` })));
  // Only rows from now on count, so other tests cannot change the result.
  const since = new Date();
  const reserve = (userId: string) =>
    aiBudget.reserve(db, { userId, task: "t", model: "m", promptVersion: "1", costMicros: 100 }, { userMicros: 300, appMicros: 500 }, since);
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => reserve(users[i % 2]!)));
  expect(results.filter((result) => "id" in result)).toHaveLength(5);
  const spent = await Promise.all(users.map((id) => aiBudget.spentSince(db, id, since)));
  expect(Math.max(...spent.map((s) => s.userMicros))).toBe(300);
  expect(spent[0]!.appMicros).toBe(500);
});
