import { DEMO_EMAIL } from "@apex/auth";
import { connect, runMigrations, schema } from "@apex/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { resetDemo } from "./demo.ts";

const url = process.env.TEST_DATABASE_URL ?? "";
const { db, close } = connect(url, () => {});
beforeAll(async () => {
  if (!url) throw new Error("TEST_DATABASE_URL is required");
  await runMigrations(url);
}, 30_000);
afterAll(() => close());

it("creates and resets the demo account on real PostgreSQL", async () => {
  const storage = { put: async () => {}, get: async () => new Uint8Array(), remove: async () => {} };
  const reset = () => resetDemo({ db, storage, password: "only used in this test", log: { warn: () => {} } });
  await reset();
  const [first] = await db.select().from(schema.user).where(eq(schema.user.email, DEMO_EMAIL));
  const posts = () => db.select({ id: schema.post.id }).from(schema.post).where(eq(schema.post.userId, first!.id));
  const before = await posts();
  expect(before.length).toBeGreaterThan(5);
  await reset();
  const after = await posts();
  expect(after).toHaveLength(before.length);
  expect(after.some(({ id }) => before.some((old) => old.id === id))).toBe(false);
}, 30_000);
