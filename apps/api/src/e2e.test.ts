import { createLogger } from "@apex/config";
import { publishDuePost } from "@apex/core";
import { schema } from "@apex/db";
import { mockLinkedIn } from "@apex/integrations";
import type { PostView } from "@apex/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sweep } from "../../worker/src/sweep.ts";
import { PASSWORD, startTestApp, type TestApp } from "./test-helpers.ts";

let t: TestApp;
beforeAll(async () => void (t = await startTestApp()), 30_000);
afterAll(() => t.stop());

/** One round of the real worker code. Only the queue is replaced by a direct call. */
const workerRound = () =>
  sweep({
    db: t.db,
    logger: createLogger("test", "silent"),
    enqueue: async (postId) => void (await publishDuePost({ db: t.db, publishers: { mock: mockLinkedIn() } }, postId)),
    alerts: { email: { send: async (message) => void t.outbox.push(message) }, to: "alerts@example.com", appUrl: "https://app.test" },
  });

it("goes from registration to analytics", async () => {
  const email = "owner@example.com";
  const client = t.browser();

  // Register and verify. Signing in before that is refused.
  await client.auth("sign-up/email", { name: "Owner", email, password: PASSWORD });
  expect((await client.auth("sign-in/email", { email, password: PASSWORD })).statusCode).toBe(403);
  await client.auth("verify-email-token", { token: t.tokenFor(email) });
  expect((await client.auth("sign-in/email", { email, password: PASSWORD })).statusCode).toBe(200);

  // Turn on 2FA, then sign in again with a code.
  const { code } = await t.enableTwoFactor(client);
  expect((await client.auth("two-factor/verify-totp", { code: await code() })).statusCode).toBe(200);
  await client.auth("sign-out");
  await client.auth("sign-in/email", { email, password: PASSWORD });
  expect((await client.get("/api/me")).statusCode).toBe(401);
  expect((await client.auth("two-factor/verify-totp", { code: await code(1) })).statusCode).toBe(200);
  expect((await client.get("/api/me")).json()).toMatchObject({ email, twoFactorEnabled: true });

  // Create a draft with AI. It waits for approval, and the worker leaves it alone.
  const created: PostView = (await client.post("/api/ai/draft", { idea: "Automation", variations: 1 })).json().post;
  expect(created.status).toBe("pending_approval");
  await workerRound();
  const load = async (): Promise<PostView> => (await client.get(`/api/posts/${created.id}`)).json().post;
  expect((await load()).status).toBe("pending_approval");

  // Approve and schedule. Nothing happens before the time comes.
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
  const approved = await client.post(`/api/posts/${created.id}/approve`, { contentHash: created.contentHash, localTime: tomorrow });
  expect(approved.json().post).toMatchObject({ status: "scheduled", scheduledLocal: tomorrow });
  await workerRound();
  expect((await load()).status).toBe("scheduled");

  // The time comes: move the clock of this one post instead of waiting a day.
  await t.db.update(schema.post).set({ scheduledAt: new Date(Date.now() - 1_000) }).where(eq(schema.post.id, created.id));
  await workerRound();
  await workerRound();
  expect(await load()).toMatchObject({ status: "published", statusLabel: "Published (Mock)" });
  expect(await t.db.select().from(schema.publicationAttempt)).toHaveLength(1);

  // The results appear in analytics.
  const analytics = (await client.get("/api/analytics?days=7")).json();
  expect(analytics).toMatchObject({ source: "mock", published: { real: 0, mock: 1 } });
  expect(analytics.totals.impressions).toBeGreaterThan(0);
  expect(analytics.best[0].id).toBe(created.id);
});
