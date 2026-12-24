import { randomBytes } from "node:crypto";
import { publishDuePost } from "@apex/core";
import { schema } from "@apex/db";
import { linkedInConnector } from "@apex/integrations";
import type { LinkedInView, PostView } from "@apex/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_URL, startTestApp, type TestApp } from "./test-helpers.ts";

const TOKEN = "secret-access-token";
let t: TestApp;
type Client = Awaited<ReturnType<TestApp["signedInUser"]>>;
let a: Client;
let b: Client;
let exchanges = 0;

/** Plays LinkedIn's side. The code decides who signs in. */
const fakeLinkedIn = (async (url: string, init: RequestInit) => {
  if (url.endsWith("/accessToken")) {
    exchanges += 1;
    const code = new URLSearchParams(String(init.body)).get("code");
    if (code === "bad") return Response.json({ error: "invalid_request" }, { status: 401 });
    return Response.json({ access_token: `${TOKEN}-${code}`, expires_in: 5_184_000, scope: "openid,profile,w_member_social" });
  }
  const member = new Headers(init.headers).get("authorization")!.split("-").at(-1)!;
  return Response.json({ sub: `member-${member}`, name: `Person ${member}` });
}) as typeof fetch;

beforeAll(async () => {
  const connector = linkedInConnector({
    clientId: "client",
    clientSecret: "client-secret",
    redirectUri: `${APP_URL}/api/linkedin/callback`,
    tokenKey: { key: randomBytes(32), version: 1 },
    fetcher: fakeLinkedIn,
  });
  t = await startTestApp({ linkedIn: { connector, realPublishing: { enabled: true, allowlist: ["a@example.com", "demo@example.com"] } } });
  a = await t.signedInUser("a@example.com");
  b = await t.signedInUser("b@example.com");
}, 30_000);
afterAll(() => t.stop());

async function start(client: Client) {
  const response = await client.post("/api/linkedin/connect");
  expect(response.statusCode).toBe(200);
  return new URL(response.json().url).searchParams.get("state")!;
}
const finish = async (client: Client, query: Record<string, string>) =>
  (await client.get(`/api/linkedin/callback?${new URLSearchParams(query)}`)).headers.location;
const connect = async (client: Client, code: string) => finish(client, { code, state: await start(client) });
const view = async (client: Client): Promise<LinkedInView> => (await client.get("/api/linkedin")).json();

const draft = async (client: Client): Promise<PostView> => (await client.post("/api/posts", { body: "Where to?" })).json().post;
const target = (client: Client, post: PostView, provider: string) =>
  client.post(`/api/posts/${post.id}/target`, { revision: post.revision, provider });

describe("connecting", () => {
  it("connects, shows the name, and never shows or logs the token", async () => {
    expect((await view(a)).connection).toBeNull();
    expect(await connect(a, "a")).toBe("/linkedin?result=connected");
    const response = await a.get("/api/linkedin");
    expect(response.json()).toMatchObject({ available: true, publishing: true, connection: { name: "Person a", status: "active" } });
    const stored = JSON.stringify(await t.db.select().from(schema.linkedinConnection));
    const states = JSON.stringify(await t.db.select().from(schema.oauthState));
    for (const text of [response.body, stored, states, t.logs()]) expect(text).not.toContain(TOKEN);
  });

  it("uses a state only once", async () => {
    const state = await start(a);
    expect(await finish(a, { code: "a", state })).toBe("/linkedin?result=connected");
    const before = exchanges;
    expect(await finish(a, { code: "a", state })).toBe("/linkedin?result=expired");
    expect(exchanges).toBe(before);
  });

  it("refuses a state of another user, of another session, and a made-up one", async () => {
    const before = exchanges;
    const state = await start(a);
    expect(await finish(b, { code: "a", state })).toBe("/linkedin?result=expired");
    const second = t.browser();
    await second.auth("sign-in/email", { email: "a@example.com", password: "correct horse battery" });
    expect(await finish(second, { code: "a", state })).toBe("/linkedin?result=expired");
    expect(await finish(a, { code: "a", state: "made-up" })).toBe("/linkedin?result=expired");
    expect(await finish(a, { code: "a" })).toBe("/linkedin?result=expired");
    expect(await finish(t.browser(), { code: "a", state })).toBe("/login");
    expect(exchanges).toBe(before);
    expect((await view(b)).connection).toBeNull();
  });

  it("explains a cancelled and a failed connection, and keeps the old one", async () => {
    expect(await finish(a, { error: "user_cancelled_authorize", state: await start(a) })).toBe("/linkedin?result=cancelled");
    expect(await connect(a, "bad")).toBe("/linkedin?result=failed");
    expect((await view(a)).connection?.name).toBe("Person a");
  });

  it("warns early, and after LinkedIn stops accepting the token", async () => {
    const change = (values: object) =>
      t.findUser("a@example.com").then(({ id }) =>
        t.db.update(schema.linkedinConnection).set(values).where(eq(schema.linkedinConnection.userId, id)),
      );
    await change({ expiresAt: new Date(Date.now() + 6 * 86_400_000) });
    expect((await view(a)).connection?.status).toBe("expiring");
    await change({ expiresAt: new Date(Date.now() - 1000) });
    expect((await view(a)).connection?.status).toBe("expired");
    await change({ expiresAt: new Date(Date.now() + 50 * 86_400_000), invalid: true });
    expect((await view(a)).connection?.status).toBe("expired");
    await connect(a, "a");
    expect((await view(a)).connection?.status).toBe("active");
  });

  it("is not possible for the demo account", async () => {
    const demo = await t.signedInUser("demo@example.com");
    const { id } = await t.findUser("demo@example.com");
    await t.db.update(schema.user).set({ isDemo: true }).where(eq(schema.user.id, id));
    expect((await demo.post("/api/linkedin/connect")).statusCode).toBe(403);
    expect(await view(demo)).toMatchObject({ available: false, publishing: false });
  });
});

describe("choosing where a post goes", () => {

  it("allows LinkedIn only for a listed user with a connection", async () => {
    const mine = await target(a, await draft(a), "official");
    expect(mine.json().post).toMatchObject({ provider: "official" });
    await connect(b, "b");
    expect((await view(b)).publishing).toBe(false);
    const theirs = await draft(b);
    expect((await target(b, theirs, "official")).statusCode).toBe(403);
    expect((await target(b, theirs, "mock")).statusCode).toBe(200);
  });

  it("does not let a client name the account or touch another user's post", async () => {
    const post = await draft(a);
    const extra = { revision: post.revision, provider: "official", targetAccount: "urn:li:person:x" };
    expect((await a.post(`/api/posts/${post.id}/target`, extra)).statusCode).toBe(400);
    const other = await draft(b);
    expect((await target(a, other, "official")).statusCode).toBe(404);
  });
});

describe("the link to a published post", () => {
  it("is shown for a real post only, and only to its owner", async () => {
    const publish = async (provider: "mock" | "official", externalId: string) => {
      const chosen = (await target(a, await draft(a), provider)).json().post as PostView;
      const pending = (await a.post(`/api/posts/${chosen.id}/submit`, { revision: chosen.revision })).json().post as PostView;
      expect((await a.post(`/api/posts/${chosen.id}/approve`, { contentHash: pending.contentHash, localTime: null })).statusCode).toBe(200);
      const publisher = { publish: async () => ({ kind: "published" as const, externalId }) };
      const realPublishing = { enabled: true, allowlist: ["a@example.com"] };
      expect(await publishDuePost({ db: t.db, publishers: { mock: publisher, official: publisher }, realPublishing }, chosen.id)).toBe("published");
      return chosen.id;
    };
    const url = async (client: Client, id: string) => (await client.get(`/api/posts/${id}`)).json().publication?.url;
    const real = await publish("official", "urn:li:share:7012");
    expect(await url(a, real)).toBe("https://www.linkedin.com/feed/update/urn:li:share:7012/");
    expect((await b.get(`/api/posts/${real}`)).statusCode).toBe(404);
    // LinkedIn did not give an ID, or the post was only simulated.
    expect(await url(a, await publish("official", "not returned"))).toBeNull();
    expect(await url(a, await publish("mock", "urn:li:share:7012"))).toBeNull();
  });
});

describe("disconnecting", () => {
  it("removes only the user's own connection", async () => {
    expect((await a.delete("/api/linkedin")).statusCode).toBe(204);
    expect((await view(a)).connection).toBeNull();
    expect((await view(b)).connection?.name).toBe("Person b");
  });

  it("requires sign-in everywhere", async () => {
    const guest = t.browser();
    expect((await guest.get("/api/linkedin")).statusCode).toBe(401);
    expect((await guest.post("/api/linkedin/connect")).statusCode).toBe(401);
    expect((await guest.delete("/api/linkedin")).statusCode).toBe(401);
  });
});

it("says so when LinkedIn is not set up on the server", async () => {
  const plain = await startTestApp();
  try {
    const client = await plain.signedInUser("c@example.com");
    expect(await view(client)).toMatchObject({ available: false, publishing: false, connection: null });
    expect((await client.post("/api/linkedin/connect")).statusCode).toBe(503);
  } finally {
    await plain.stop();
  }
}, 30_000);
