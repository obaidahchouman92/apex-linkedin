import { publishDuePost } from "@apex/core";
import { schema, userScope } from "@apex/db";
import { mockLinkedIn } from "@apex/integrations";
import type { BrandProfile, PostView } from "@apex/shared";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "./test-helpers.ts";

let t: TestApp;
type Client = Awaited<ReturnType<TestApp["signedInUser"]>>;
let a: Client;
let b: Client;

beforeAll(async () => {
  t = await startTestApp();
  a = await t.signedInUser("a@example.com");
  b = await t.signedInUser("b@example.com");
}, 30_000);
afterAll(() => t.stop());

/** A clock time some days from now. The test users are on UTC. */
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 16);

async function newPost(client: Client, body = "A first draft"): Promise<PostView> {
  const response = await client.post("/api/posts", { body });
  expect(response.statusCode).toBe(201);
  return response.json().post;
}
async function submitted(client: Client, body?: string): Promise<PostView> {
  const post = await newPost(client, body);
  return (await client.post(`/api/posts/${post.id}/submit`, { revision: post.revision })).json().post;
}
const approve = (client: Client, post: PostView, localTime: string | null = inDays(2)) =>
  client.post(`/api/posts/${post.id}/approve`, { contentHash: post.contentHash, localTime });
async function scheduled(client: Client, body?: string, localTime?: string): Promise<PostView> {
  const response = await approve(client, await submitted(client, body), localTime);
  expect(response.statusCode).toBe(200);
  return response.json().post;
}
const activeApprovals = (postId: string) =>
  t.db.select().from(schema.approval).where(and(eq(schema.approval.itemId, postId), isNull(schema.approval.revokedAt)));

const profile: BrandProfile = {
  biography: "I run a consulting firm.",
  background: "",
  audience: "Owners of small companies",
  idealCustomer: "",
  tone: "Warm and direct",
  writingStyle: "",
  guidelines: "",
  preferredWording: "",
  pillars: ["Automation"],
  topics: [],
  coreMessages: [],
  restrictedTopics: ["Politics"],
  callsToAction: [],
};

describe("brand and knowledge", () => {
  it("saves and replaces the brand profile", async () => {
    expect((await a.get("/api/brand")).json()).toEqual({ profile: null });
    expect((await a.put("/api/brand", profile)).statusCode).toBe(200);
    await a.put("/api/brand", { ...profile, tone: "Calm" });
    expect((await a.get("/api/brand")).json().profile).toEqual({ ...profile, tone: "Calm" });
  });

  it("creates, finds, edits and deletes an entry", async () => {
    const entry = { type: "case_study", title: "Faster invoicing", content: "We automated 100% of the invoices." };
    const { id } = (await a.post("/api/knowledge", entry)).json();
    await a.post("/api/knowledge", { type: "story", title: "First job", content: "I sold bikes." });

    const found = async (query: string) =>
      (await a.get(`/api/knowledge?${query}`)).json().entries.map((e: { title: string }) => e.title);
    expect(await found("q=automating")).toEqual(["Faster invoicing"]);
    expect(await found("q=voic")).toEqual(["Faster invoicing"]);
    expect(await found("type=story")).toEqual(["First job"]);
    expect(await found("q=%25")).toEqual(["Faster invoicing"]);
    expect(await found("q=nothing-like-this")).toEqual([]);

    expect((await a.put(`/api/knowledge/${id}`, { ...entry, title: "Renamed" })).statusCode).toBe(204);
    expect(await found("q=renamed")).toEqual(["Renamed"]);
    expect((await a.delete(`/api/knowledge/${id}`)).statusCode).toBe(204);
    expect(await found("q=renamed")).toEqual([]);
  });

  it("refuses unknown fields and types", async () => {
    expect((await a.put("/api/brand", { ...profile, userId: "x" })).statusCode).toBe(400);
    expect((await a.post("/api/knowledge", { type: "other", title: "x", content: "y" })).statusCode).toBe(400);
  });
});

describe("approval", () => {
  it("goes from draft to scheduled only through approval", async () => {
    const draft = await newPost(a);
    expect(draft.statusLabel).toBe("Draft");
    expect((await approve(a, draft)).statusCode).toBe(409);
    const pending = await submitted(a);
    expect(pending.statusLabel).toBe("Pending Approval");
    const done = (await approve(a, pending)).json().post;
    expect(done.statusLabel).toBe("Scheduled");
    expect(await activeApprovals(pending.id)).toMatchObject([{ contentHash: pending.contentHash }]);
  });

  it("cancels the approval when the text is edited", async () => {
    const post = await scheduled(a);
    const edit = await a.put(`/api/posts/${post.id}`, { body: "Something else", revision: post.revision });
    expect(edit.json().post).toMatchObject({ status: "pending_approval", scheduledLocal: null });
    expect(await activeApprovals(post.id)).toEqual([]);
    // The old fingerprint no longer counts.
    expect((await approve(a, post)).statusCode).toBe(409);
  });

  it("does not approve text that changed in another tab", async () => {
    const seen = await submitted(a, "Version one");
    await a.put(`/api/posts/${seen.id}`, { body: "Version two", revision: seen.revision });
    expect((await approve(a, seen)).statusCode).toBe(409);
    expect((await a.get(`/api/posts/${seen.id}`)).json().post.status).toBe("pending_approval");
  });

  it("rejects an edit based on an old version", async () => {
    const post = await newPost(a);
    await a.put(`/api/posts/${post.id}`, { body: "Newer", revision: post.revision });
    const stale = await a.put(`/api/posts/${post.id}`, { body: "Older", revision: post.revision });
    expect(stale.statusCode).toBe(409);
    expect((await a.get(`/api/posts/${post.id}`)).json().post.body).toBe("Newer");
  });

  it("keeps the approval when only the time changes, and cancels it when unscheduled", async () => {
    const post = await scheduled(a);
    const time = inDays(5);
    const moved = await a.post(`/api/posts/${post.id}/reschedule`, { localTime: time });
    expect(moved.json().post).toMatchObject({ status: "scheduled", scheduledLocal: time });
    expect(await activeApprovals(post.id)).toHaveLength(1);
    const back = await a.post(`/api/posts/${post.id}/unschedule`);
    expect(back.json().post).toMatchObject({ status: "draft", scheduledLocal: null });
    expect(await activeApprovals(post.id)).toEqual([]);
  });

  it("returns a rejected post to draft with the reason", async () => {
    const post = await submitted(a);
    const rejected = await a.post(`/api/posts/${post.id}/reject`, { reason: "Too formal" });
    expect(rejected.json().post).toMatchObject({ status: "draft", rejectionReason: "Too formal" });
  });

  it("refuses past, distant and invalid times without approving", async () => {
    const post = await submitted(a);
    for (const time of [inDays(-1), inDays(400), "2027-02-30T09:00"]) {
      expect((await approve(a, post, time)).statusCode).toBe(422);
    }
    expect(await activeApprovals(post.id)).toEqual([]);
  });

  it("approves only once when two requests arrive together", async () => {
    const post = await submitted(a);
    const results = await Promise.all([approve(a, post), approve(a, post)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await activeApprovals(post.id)).toHaveLength(1);
  });

  it("does not let a client set the status, provider or origin", async () => {
    for (const extra of [{ status: "scheduled" }, { provider: "official" }, { origin: "manual" }, { userId: "x" }]) {
      expect((await a.post("/api/posts", { body: "Hi", ...extra })).statusCode).toBe(400);
    }
  });

  it("does not edit or delete a published post, and labels the mock", async () => {
    const post = await scheduled(a);
    await t.db.update(schema.post).set({ status: "published" }).where(eq(schema.post.id, post.id));
    expect((await a.get(`/api/posts/${post.id}`)).json().post.statusLabel).toBe("Published (Mock)");
    expect((await a.put(`/api/posts/${post.id}`, { body: "x", revision: post.revision })).statusCode).toBe(409);
    expect((await a.delete(`/api/posts/${post.id}`)).statusCode).toBe(409);
  });
});

describe("failed posts", () => {
  it("needs a confirmed check of LinkedIn after an unknown outcome", async () => {
    const post = (await approve(a, await submitted(a, "Demo #mock-timeout"), null)).json().post as PostView;
    await publishDuePost({ db: t.db, publishers: { mock: mockLinkedIn() } }, post.id);
    const shown = (await a.get(`/api/posts/${post.id}`)).json();
    expect(shown).toMatchObject({ post: { status: "failed" }, publication: { state: "unknown", attempts: 1 } });
    expect(shown.publication.error).toContain("did not answer in time");

    expect((await a.post(`/api/posts/${post.id}/retry`)).statusCode).toBe(409);
    expect((await a.post(`/api/posts/${post.id}/resolve`, { onLinkedIn: false })).statusCode).toBe(400);
    const checked = { checkedLinkedIn: true, onLinkedIn: false };
    expect((await a.post(`/api/posts/${post.id}/resolve`, checked)).statusCode).toBe(200);
    expect((await a.post(`/api/posts/${post.id}/retry`)).json().post.status).toBe("scheduled");
  });
});

describe("posts and calendar", () => {
  it("keeps every saved version", async () => {
    const post = await newPost(a, "One");
    await a.put(`/api/posts/${post.id}`, { body: "Two", revision: post.revision });
    const { versions } = (await a.get(`/api/posts/${post.id}`)).json();
    expect(versions.map((v: { body: string }) => v.body)).toEqual(["Two", "One"]);
  });

  it("searches and filters", async () => {
    const post = await scheduled(a, "Notes about zeppelins");
    const list = async (query: string) => (await a.get(`/api/posts?${query}`)).json();
    expect((await list("q=zeppelin")).posts.map((p: PostView) => p.id)).toEqual([post.id]);
    expect((await list("q=zeppelin&status=draft")).total).toBe(0);
    expect((await list("q=zeppelin&status=scheduled")).total).toBe(1);
    expect((await a.get("/api/posts?status=unknown")).statusCode).toBe(400);
  });

  it("refuses text over the LinkedIn limit", async () => {
    expect((await a.post("/api/posts", { body: "x".repeat(3001) })).statusCode).toBe(400);
  });

  it("says that a post is being published, instead of scheduled, once its time has come", async () => {
    const draft = (await a.post("/api/posts", { body: "Right now" })).json().post as PostView;
    const pending = (await a.post(`/api/posts/${draft.id}/submit`, { revision: draft.revision })).json().post as PostView;
    const now = (await a.post(`/api/posts/${draft.id}/approve`, { contentHash: pending.contentHash, localTime: null })).json().post;
    expect(now).toMatchObject({ status: "scheduled", statusLabel: "Publishing", publishing: "now" });

    const later = await scheduled(a, "Next year");
    expect(later).toMatchObject({ statusLabel: "Scheduled", publishing: null });

    // The worker has not sent it for some minutes, so the user should know.
    await t.db.update(schema.post).set({ scheduledAt: new Date(Date.now() - 3 * 60_000) }).where(eq(schema.post.id, draft.id));
    expect((await a.get(`/api/posts/${draft.id}`)).json().post).toMatchObject({ statusLabel: "Publishing", publishing: "late" });
    await a.delete(`/api/posts/${draft.id}`);
  });

  it("starts with the time zone of the device, and never replaces a choice", async () => {
    const client = await t.signedInUser("device@example.com");
    const zone = async () => (await client.get("/api/me")).json().timeZone;
    const device = (timeZone: string) => client.put("/api/me/time-zone/device", { timeZone });
    expect(await zone()).toBe("UTC");
    expect((await device("Mars/Base")).statusCode).toBe(400);
    expect((await device("Europe/Berlin")).json()).toEqual({ changed: true });
    expect(await zone()).toBe("Europe/Berlin");
    // Travelling does not move the user's clock.
    expect((await device("Asia/Tokyo")).json()).toEqual({ changed: false });
    expect(await zone()).toBe("Europe/Berlin");
    // UTC can also be a choice.
    await client.put("/api/me/time-zone", { timeZone: "UTC" });
    expect((await device("Asia/Tokyo")).json()).toEqual({ changed: false });
    expect(await zone()).toBe("UTC");
    expect((await t.browser().put("/api/me/time-zone/device", { timeZone: "Asia/Tokyo" })).statusCode).toBe(401);
  });

  it("puts a post on the right day in the user's time zone", async () => {
    const client = await t.signedInUser("tokyo@example.com");
    expect((await client.put("/api/me/time-zone", { timeZone: "Mars/Base" })).statusCode).toBe(400);
    expect((await client.put("/api/me/time-zone", { timeZone: "Asia/Tokyo" })).statusCode).toBe(204);
    const next = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 2, 1));
    const month = next.toISOString().slice(0, 7);
    // Early on the 1st in Tokyo is still the previous month in UTC.
    const post = await scheduled(client, "Early bird", `${month}-01T03:00`);
    const calendar = (await client.get(`/api/calendar?month=${month}`)).json();
    expect(calendar.timeZone).toBe("Asia/Tokyo");
    expect(calendar.posts).toMatchObject([{ id: post.id, scheduledLocal: `${month}-01T03:00` }]);
  });
});

describe("isolation between users", () => {
  it("hides and protects another user's brand, knowledge and posts", async () => {
    await a.put("/api/brand", { ...profile, biography: "Private to A" });
    expect((await b.get("/api/brand")).body).not.toContain("Private to A");

    const entry = { type: "story", title: "Secret of A", content: "Only for A" };
    const { id: entryId } = (await a.post("/api/knowledge", entry)).json();
    expect((await b.get("/api/knowledge?q=Secret")).json()).toMatchObject({ entries: [], total: 0 });
    expect((await b.put(`/api/knowledge/${entryId}`, entry)).statusCode).toBe(404);
    expect((await b.delete(`/api/knowledge/${entryId}`)).statusCode).toBe(404);

    const pending = await submitted(a, "Unpublished idea of A");
    const live = await scheduled(a, "Scheduled idea of A");
    const month = live.scheduledLocal!.slice(0, 7);
    expect((await b.get("/api/posts?q=idea")).json()).toMatchObject({ posts: [], total: 0 });
    expect((await b.get(`/api/calendar?month=${month}`)).json().posts).toEqual([]);

    const attempts = [
      b.get(`/api/posts/${pending.id}`),
      b.put(`/api/posts/${pending.id}`, { body: "Hacked", revision: pending.revision }),
      b.delete(`/api/posts/${pending.id}`),
      b.post(`/api/posts/${pending.id}/submit`, { revision: pending.revision }),
      approve(b, pending),
      b.post(`/api/posts/${pending.id}/reject`),
      b.post(`/api/posts/${live.id}/reschedule`, { localTime: inDays(9) }),
      b.post(`/api/posts/${live.id}/unschedule`),
      b.post(`/api/posts/${live.id}/retry`),
      b.post(`/api/posts/${live.id}/resolve`, { checkedLinkedIn: true, onLinkedIn: false }),
    ];
    for (const response of await Promise.all(attempts)) expect(response.statusCode).toBe(404);

    expect((await a.get(`/api/posts/${pending.id}`)).json().post).toEqual(pending);
    expect((await a.get(`/api/posts/${live.id}`)).json().post).toEqual(live);
  });

  it("does not let the database attach a version to another user's post", async () => {
    const post = await newPost(a);
    const { id } = await t.findUser("b@example.com");
    await expect(userScope(t.db, id).posts.addVersion(post.id, "Hacked", "manual")).rejects.toThrow();
  });

  it("requires sign-in", async () => {
    for (const url of ["/api/brand", "/api/knowledge", "/api/posts", "/api/calendar?month=2027-01"]) {
      expect((await t.browser().get(url)).statusCode).toBe(401);
    }
    expect((await t.browser().post("/api/posts", { body: "Hi" })).statusCode).toBe(401);
  });
});
