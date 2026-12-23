import { memoryLimiter } from "@apex/auth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PASSWORD, startTestApp, type TestApp } from "./test-helpers.ts";

let t: TestApp;
beforeAll(async () => void (t = await startTestApp()), 30_000);
afterAll(() => t.stop());

it("blocks an address that keeps guessing, without locking out the real user", async () => {
  const email = "target@example.com";
  await t.register(email);
  const attacker = t.browser("198.51.100.9");
  const statuses: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    statuses.push((await attacker.auth("sign-in/email", { email, password: `wrong password ${i}` })).statusCode);
  }
  expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
  expect(statuses.slice(10)).toEqual([429, 429]);
  const owner = await t.browser("203.0.113.50").auth("sign-in/email", { email, password: PASSWORD });
  expect(owner.statusCode).toBe(200);
}, 20_000);

it("limits emails to one address without revealing it", async () => {
  const email = "mailbomb@example.com";
  await t.register(email);
  const before = t.outbox.length;
  const answers = new Set<number>();
  for (let i = 0; i < 8; i += 1) {
    answers.add((await t.browser(`198.51.100.${i}`).auth("request-password-reset", { email })).statusCode);
  }
  expect([...answers]).toEqual([200]);
  expect(t.outbox.length - before).toBe(5);
});

it("limits sign-in requests from one address", async () => {
  const strict = await startTestApp({ limitByIp: true });
  try {
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      const body = { email: `u${i}@example.com`, password: "wrong password 1" };
      statuses.push((await strict.browser().auth("sign-in/email", body)).statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  } finally {
    await strict.stop();
  }
}, 20_000);

it("allows requests again after the window ends", async () => {
  let now = 0;
  const limiter = memoryLimiter(() => now);
  const rule = { window: 10, max: 1 };
  expect((await limiter.consume("k", rule)).allowed).toBe(true);
  expect(await limiter.consume("k", rule)).toMatchObject({ allowed: false, retryAfter: 10 });
  now = 10_000;
  expect((await limiter.consume("k", rule)).allowed).toBe(true);
});

describe("emails and storage", () => {
  it("sends only a few emails to one address, whatever the sign-up form is used for", async () => {
    const t = await startTestApp();
    await t.register("victim@example.com");
    for (let i = 0; i < 8; i += 1) {
      const response = await t.browser().auth("sign-up/email", { name: "X", email: "victim@example.com", password: PASSWORD });
      expect(response.statusCode).toBe(200);
    }
    // One confirmation, and at most five notices.
    expect(t.outbox.filter((mail) => mail.to === "victim@example.com")).toHaveLength(6);
    await t.stop();
  }, 30_000);

  it("limits new accounts from one network, but not from another", async () => {
    const t = await startTestApp();
    const signUp = (ip: string, i: number) => t.browser(ip).auth("sign-up/email", { name: "X", email: `new${i}@example.com`, password: PASSWORD });
    for (let i = 0; i < 20; i += 1) expect((await signUp("203.0.113.9", i)).statusCode).toBe(200);
    expect((await signUp("203.0.113.9", 20)).statusCode).toBe(429);
    expect((await signUp("203.0.113.10", 21)).statusCode).toBe(200);
    await t.stop();
  }, 30_000);

  it("limits uploads per user", async () => {
    const t = await startTestApp();
    const client = await t.signedInUser("uploads@example.com");
    const { post } = (await client.post("/api/posts", { body: "Text" })).json();
    const upload = () => client.upload(`/api/posts/${post.id}/media/upload`, Buffer.from("no image"), { revision: "1" });
    for (let i = 0; i < 15; i += 1) expect((await upload()).statusCode).toBe(422);
    expect((await upload()).statusCode).toBe(429);
    await t.stop();
  }, 30_000);
});
