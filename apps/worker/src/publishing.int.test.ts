import { createLogger } from "@apex/config";
import { publishDuePost } from "@apex/core";
import { connect, runMigrations } from "@apex/db";
import type { LinkedInPublisher } from "@apex/integrations";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { addUser, approvedPost } from "../../../packages/core/src/test-users.ts";
import { startPublishQueue } from "./queue.ts";

const databaseUrl = process.env.TEST_DATABASE_URL ?? "";
const redisUrl = process.env.TEST_REDIS_URL ?? "";
// Two separate connection pools, like two workers.
const one = connect(databaseUrl, () => {});
const two = connect(databaseUrl, () => {});

beforeAll(async () => {
  if (!databaseUrl || !redisUrl) throw new Error("TEST_DATABASE_URL and TEST_REDIS_URL are required");
  await runMigrations(databaseUrl);
}, 30_000);
afterAll(async () => void (await Promise.all([one.close(), two.close()])));

function counter() {
  const calls: string[] = [];
  const publisher: LinkedInPublisher = {
    publish: async ({ publicationId }) => {
      calls.push(publicationId);
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { kind: "published", externalId: "x" };
    },
  };
  return { calls, publisher };
}

it("sends once when two workers compete in real PostgreSQL", async () => {
  const post = await approvedPost(await addUser(one.db));
  const { calls, publisher } = counter();
  const jobs = [one, two, one, two, one, two].map(({ db }) =>
    publishDuePost({ db, publishers: { mock: publisher } }, post.id),
  );
  expect((await Promise.all(jobs)).filter((r) => r === "published")).toHaveLength(1);
  expect(calls).toHaveLength(1);
});

it("sends once when the same job goes through real Redis many times", async () => {
  const scope = await addUser(one.db);
  const post = await approvedPost(scope);
  const { calls, publisher } = counter();
  const name = `test-${crypto.randomUUID()}`;
  const logger = createLogger("test", "error");
  const queues = [one, two].map(({ db }) => startPublishQueue(redisUrl, { db, publishers: { mock: publisher } }, logger, name));
  try {
    for (let i = 0; i < 5; i += 1) await Promise.all(queues.map((queue) => queue.enqueue(post.id)));
    await vi.waitFor(async () => expect((await scope.posts.get(post.id))?.status).toBe("published"), 10_000);
    await queues[0]!.enqueue(post.id);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(calls).toHaveLength(1);
  } finally {
    await Promise.all(queues.map((queue) => queue.close()));
  }
}, 20_000);
