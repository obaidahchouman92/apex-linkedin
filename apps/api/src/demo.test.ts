import { DEMO_EMAIL } from "@apex/auth";
import { schema } from "@apex/db";
import type { FileStorage } from "@apex/integrations";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetDemo } from "./demo.ts";
import { startTestApp, type TestApp } from "./test-helpers.ts";

const password = "a demo password for tests";
let t: TestApp;
const removed: string[] = [];
const storage: FileStorage = { put: async () => {}, get: async () => new Uint8Array(), remove: async (key) => void removed.push(key) };
const reset = () => resetDemo({ db: t.db, storage, password, log: { warn: () => {} } });
const signIn = async () => {
  const client = t.browser();
  expect((await client.auth("sign-in/email", { email: DEMO_EMAIL, password })).statusCode).toBe(200);
  return client;
};

beforeAll(async () => {
  t = await startTestApp({ linkedIn: { realPublishing: { enabled: true, allowlist: [DEMO_EMAIL, "*"] } } });
}, 30_000);
afterAll(() => t.stop());

describe("demo account", () => {
  it("refuses to take over a normal account", async () => {
    await t.register(DEMO_EMAIL);
    const before = await t.findUser(DEMO_EMAIL);
    await expect(reset()).rejects.toThrow("Nothing was changed");
    expect(await t.findUser(DEMO_EMAIL)).toEqual(before);
    await t.db.delete(schema.user).where(eq(schema.user.id, before.id));
  });

  it("shows every status with sample data, and sends no alert about the sample failure", async () => {
    await reset();
    const client = await signIn();
    expect((await client.get("/api/me")).json()).toMatchObject({ isDemo: true, twoFactorEnabled: false });
    // One visitor's device must not change the clock for the others.
    expect((await client.put("/api/me/time-zone/device", { timeZone: "Asia/Tokyo" })).json()).toEqual({ changed: false });
    const { posts } = (await client.get("/api/posts")).json();
    expect(new Set(posts.map((post: { status: string }) => post.status))).toEqual(new Set(["draft", "pending_approval", "scheduled", "published", "failed"]));
    expect((await client.get("/api/analytics?days=30")).json()).toMatchObject({ published: { real: 0, mock: 4 } });
    expect((await client.get("/api/engagement")).json().total).toBeGreaterThan(5);
    expect(await t.db.select().from(schema.alertLog)).toEqual([]);
  });

  it("puts everything back, signs everyone out, and leaves other users and the AI budget alone", async () => {
    const other = await t.signedInUser("other@example.com");
    await other.post("/api/posts", { body: "Not part of the demo" });
    const visitor = await signIn();
    await visitor.post("/api/posts", { body: "Left by a visitor" });
    const { id } = await t.findUser(DEMO_EMAIL);
    await t.db.insert(schema.aiUsage).values({ userId: id, task: "draft", model: "m", promptVersion: "1", status: "done", costMicros: 5 });
    await t.db.insert(schema.mediaAsset).values({ userId: id, kind: "carousel", origin: "ai", mimeType: "application/pdf", sizeBytes: 1, sha256: "x", storageKey: "visitor", pages: 2 });

    await reset();
    expect((await visitor.get("/api/me")).statusCode).toBe(401);
    const again = await signIn();
    expect((await again.get("/api/posts?q=visitor")).json().total).toBe(0);
    expect(removed).toEqual(["visitor", "visitor-1", "visitor-2"]);
    expect(await t.db.select().from(schema.aiUsage).where(eq(schema.aiUsage.userId, id))).toHaveLength(1);
    expect((await other.get("/api/posts")).json().total).toBe(1);
  });

  it("keeps visitors apart on the security page", async () => {
    const one = await signIn();
    const two = await signIn();
    const { sessions } = (await one.get("/api/sessions")).json();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].current).toBe(true);
    const [mine] = (await two.get("/api/sessions")).json().sessions;
    expect((await one.delete(`/api/sessions/${mine.id}`)).statusCode).toBe(403);
    expect((await one.delete("/api/sessions")).statusCode).toBe(403);
    expect((await two.get("/api/me")).statusCode).toBe(200);
  });

  it("cannot change its sign-in, connect LinkedIn or publish for real", async () => {
    const client = await signIn();
    expect((await client.auth("change-password", { currentPassword: password, newPassword: "another long password" })).statusCode).toBe(403);
    expect((await client.auth("two-factor/enable", { password })).statusCode).toBe(403);
    expect((await client.post("/api/linkedin/connect")).statusCode).toBe(403);
    expect((await client.get("/api/linkedin")).json()).toMatchObject({ available: false, publishing: false });
    const mails = t.outbox.length;
    await client.auth("request-password-reset", { email: DEMO_EMAIL });
    await t.browser().auth("sign-up/email", { name: "X", email: DEMO_EMAIL, password: "some other password" });
    expect(t.outbox).toHaveLength(mails);
  });
});
