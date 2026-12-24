import { type DbHandle, schema, system, type UserScope } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import type { LinkedInPublisher, PublishInput, PublishResult } from "@apex/integrations";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mayPublishForReal } from "./linkedin.ts";
import { approvePost, createPost, disconnectLinkedIn, postHash, reschedulePost, setPostTarget, submitPost } from "./posts.ts";
import { publishDuePost } from "./publishing.ts";
import { addConnection, addUser } from "./test-users.ts";

let handle: DbHandle;
let scope: UserScope;
let email: string;
let clock: Date;
let calls: PublishInput[];
let answer: PublishResult;
const TARGET = "urn:li:person:member-1";

beforeAll(async () => void (handle = await openLocalDb()), 30_000);
afterAll(() => handle.close());
beforeEach(async () => {
  clock = new Date();
  calls = [];
  answer = { kind: "published", externalId: "urn:li:share:1" };
  scope = await addUser(handle.db);
  email = `${scope.userId}@example.com`;
  await addConnection(scope);
});

const official: LinkedInPublisher = { publish: async (input) => (calls.push(input), answer) };
const publish = (postId: string, policy = { enabled: true, allowlist: [email] }) =>
  publishDuePost({ db: handle.db, publishers: { official }, realPublishing: policy, now: () => clock }, postId);

async function officialDraft(body = "For real") {
  const draft = await createPost(scope, body);
  return setPostTarget(scope, draft.id, draft.revision, "official");
}
async function officialPost() {
  const draft = await officialDraft();
  const pending = await submitPost(scope, draft.id, draft.revision);
  return approvePost(scope, pending.id, { contentHash: postHash(pending), localTime: null }, clock);
}

describe("who may publish for real", () => {
  const user = { email: "owner@example.com", emailVerified: true, isDemo: false };
  const on = { enabled: true, allowlist: ["owner@example.com"] };
  it("needs the switch, the list, a confirmed email, and never the demo account", () => {
    expect(mayPublishForReal(on, user)).toBe(true);
    expect(mayPublishForReal(on, { ...user, email: "Owner@Example.com" })).toBe(true);
    expect(mayPublishForReal({ ...on, enabled: false }, user)).toBe(false);
    expect(mayPublishForReal({ ...on, allowlist: [] }, user)).toBe(false);
    expect(mayPublishForReal(on, { ...user, email: "other@example.com" })).toBe(false);
    expect(mayPublishForReal(on, { ...user, emailVerified: false })).toBe(false);
    expect(mayPublishForReal(on, { ...user, isDemo: true })).toBe(false);
    expect(mayPublishForReal(undefined, user)).toBe(false);
  });

  it("can be opened to every confirmed account, but never to the demo account", () => {
    const everyone = { enabled: true, allowlist: ["*"] };
    expect(mayPublishForReal(everyone, { ...user, email: "anyone@example.com" })).toBe(true);
    expect(mayPublishForReal(everyone, { ...user, emailVerified: false })).toBe(false);
    expect(mayPublishForReal(everyone, { ...user, isDemo: true })).toBe(false);
    expect(mayPublishForReal({ ...everyone, enabled: false }, user)).toBe(false);
    // Only a star on its own means everybody.
    expect(mayPublishForReal({ enabled: true, allowlist: ["*@example.com"] }, user)).toBe(false);
  });
});

describe("choosing LinkedIn", () => {
  it("cancels the approval, because the target is part of what was approved", async () => {
    const draft = await createPost(scope, "Practice");
    const pending = await submitPost(scope, draft.id, draft.revision);
    const planned = await approvePost(scope, draft.id, { contentHash: postHash(pending), localTime: null }, clock);
    const changed = await setPostTarget(scope, draft.id, planned.revision, "official");
    expect(changed).toMatchObject({ status: "pending_approval", provider: "official", targetAccount: TARGET, scheduledAt: null });
    expect(await scope.approvals.active("post", draft.id)).toBeNull();
    expect(postHash(changed)).not.toBe(postHash(pending));
    const back = await setPostTarget(scope, draft.id, changed.revision, "mock");
    expect(back).toMatchObject({ provider: "mock", targetAccount: "mock" });
  });

  it("needs a working connection, and one that lasts until the post goes out", async () => {
    const draft = await officialDraft();
    const pending = await submitPost(scope, draft.id, draft.revision);
    await handle.db.update(schema.linkedinConnection).set({ expiresAt: new Date(clock.getTime() + 86_400_000) });
    const approve = (localTime: string | null) => approvePost(scope, draft.id, { contentHash: postHash(pending), localTime }, clock);
    const inDays = (days: number) => new Date(clock.getTime() + days * 86_400_000).toISOString().slice(0, 16);
    await expect(approve(inDays(3))).rejects.toThrow("Connect it again");
    await approve(inDays(0.5));
    await expect(reschedulePost(scope, draft.id, inDays(3), clock)).rejects.toThrow("Connect it again");

    await disconnectLinkedIn(scope);
    const other = await createPost(scope, "x");
    await expect(setPostTarget(scope, other.id, other.revision, "official")).rejects.toThrow("Connect your LinkedIn account first");
  });

  it("is impossible for the demo account, also directly in the database", async () => {
    const demo = await addUser(handle.db, true);
    await expect(addConnection(demo)).rejects.toThrow();
    const draft = await createPost(demo, "Demo");
    await expect(setPostTarget(demo, draft.id, draft.revision, "official")).rejects.toThrow();
    await expect(handle.db.update(schema.post).set({ provider: "official" }).where(eq(schema.post.id, draft.id))).rejects.toThrow();
  });
});

describe("publishing", () => {
  it("passes on exactly what was approved, with the connection of the owner", async () => {
    const post = await officialPost();
    expect(await publish(post.id)).toBe("published");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      userId: scope.userId,
      body: "For real",
      targetAccount: TARGET,
      connection: { memberId: "member-1", invalid: false },
    });
    expect(await scope.posts.get(post.id)).toMatchObject({ status: "published", provider: "official" });
  });

  it("saves the ID that LinkedIn gave the post", async () => {
    const post = await officialPost();
    await publish(post.id);
    expect(await scope.publications.latest(post.id)).toMatchObject({ state: "published", externalId: "urn:li:share:1" });
  });

  it("sends each person's post with their own connection when everyone may publish", async () => {
    const everyone = { enabled: true, allowlist: ["*"] };
    const first = await officialPost();
    const firstUser = scope.userId;
    scope = await addUser(handle.db);
    await addConnection(scope, "member-2");
    const pending = await submitPost(scope, ...(await officialDraft().then((post) => [post.id, post.revision] as const)));
    await approvePost(scope, pending.id, { contentHash: postHash(pending), localTime: null }, clock);
    expect(await publish(first.id, everyone)).toBe("published");
    expect(await publish(pending.id, everyone)).toBe("published");
    expect(calls.map(({ userId, targetAccount, connection }) => [userId, targetAccount, connection?.memberId])).toEqual([
      [firstUser, "urn:li:person:member-1", "member-1"],
      [scope.userId, "urn:li:person:member-2", "member-2"],
    ]);
  });

  it("never uses the connection of another user", async () => {
    const other = await addUser(handle.db);
    await addConnection(other, "member-2");
    const post = await officialPost();
    await publish(post.id);
    expect(calls[0]!.connection!.memberId).toBe("member-1");
    await disconnectLinkedIn(other);
    expect(await scope.linkedIn.get()).not.toBeNull();
    expect(await other.linkedIn.get()).toBeNull();
  });

  it.each([
    ["the switch is off", () => ({ enabled: false, allowlist: [email] })],
    ["the user is not on the list", () => ({ enabled: true, allowlist: ["someone@example.com"] })],
  ])("sends nothing when %s", async (_name, policy) => {
    const post = await officialPost();
    expect(await publish(post.id, policy())).toBe("rejected");
    expect(calls).toHaveLength(0);
    expect(await scope.publications.latest(post.id)).toMatchObject({ state: "failed", errorCode: "official_disabled" });
  });

  it("sends nothing when the account became a demo account after approval", async () => {
    const post = await officialPost();
    await handle.db.update(schema.user).set({ isDemo: true }).where(eq(schema.user.id, scope.userId));
    expect(await publish(post.id)).toBe("rejected");
    expect(calls).toHaveLength(0);
    expect((await scope.posts.get(post.id))?.status).toBe("failed");
    expect(await system.duePostIds(handle.db, clock)).not.toContain(post.id);
  });

  it("asks for a new connection when LinkedIn refuses the token, and keeps a newer one", async () => {
    answer = { kind: "rejected", code: "connection_expired" };
    const first = await officialPost();
    await publish(first.id);
    expect(await scope.linkedIn.get()).toMatchObject({ invalid: true });

    await addConnection(scope);
    expect(await scope.linkedIn.get()).toMatchObject({ invalid: false });
    const second = await officialPost();
    const reconnecting: LinkedInPublisher = { publish: async () => (await addConnection(scope), answer) };
    const deps = { db: handle.db, publishers: { official: reconnecting }, realPublishing: { enabled: true, allowlist: [email] } };
    await publishDuePost({ ...deps, now: () => clock }, second.id);
    expect(await scope.linkedIn.get()).toMatchObject({ invalid: false });
  });
});

describe("disconnecting", () => {
  it("deletes the token and cancels planned posts", async () => {
    const planned = await officialPost();
    await disconnectLinkedIn(scope);
    expect(await handle.db.select().from(schema.linkedinConnection).where(eq(schema.linkedinConnection.userId, scope.userId))).toHaveLength(0);
    expect(await scope.posts.get(planned.id)).toMatchObject({ status: "pending_approval", provider: "mock", targetAccount: "mock" });
    expect(await scope.approvals.active("post", planned.id)).toBeNull();
    expect(await publish(planned.id)).toBe("skipped");
  });
});

describe("sign-in states", () => {
  const session = async (user: UserScope) => {
    const id = crypto.randomUUID();
    await handle.db.insert(schema.session).values({ id, userId: user.userId, token: id, expiresAt: new Date(clock.getTime() + 9e6) });
    return id;
  };
  it("work once, for one session of one user, and for a short time", async () => {
    const other = await addUser(handle.db);
    const [mine, second, theirs] = [await session(scope), await session(scope), await session(other)];
    const soon = new Date(clock.getTime() + 60_000);
    await scope.linkedIn.addState({ stateHash: "s1", sessionId: mine, expiresAt: soon });
    expect(await scope.linkedIn.takeState("s1", second, clock)).toBe(false);
    expect(await other.linkedIn.takeState("s1", theirs, clock)).toBe(false);
    expect(await other.linkedIn.takeState("s1", mine, clock)).toBe(false);
    const results = await Promise.all([1, 2, 3].map(() => scope.linkedIn.takeState("s1", mine, clock)));
    expect(results.filter(Boolean)).toHaveLength(1);
    await scope.linkedIn.addState({ stateHash: "s2", sessionId: mine, expiresAt: soon });
    expect(await scope.linkedIn.takeState("s2", mine, new Date(clock.getTime() + 61_000))).toBe(false);
  });
});
