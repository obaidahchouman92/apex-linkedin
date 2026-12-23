import { type DbHandle, recordHeartbeat, schema, system, type UserScope } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { type Email, type LinkedInPublisher, mockLinkedIn, type PublishInput, type PublishResult } from "@apex/integrations";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkWorker, sendPublicationAlerts } from "./alerts.ts";
import { approvePost, deletePost, editPost, postHash, resolveUnknown, retryPost, unschedulePost } from "./posts.ts";
import { INTERRUPTED_AFTER_MS, MAX_TRIES, publishDuePost, recoverInterrupted, retryDelayMs } from "./publishing.ts";
import { addUser, approvedPost } from "./test-users.ts";

let handle: DbHandle;
let scope: UserScope;
let clock: Date;
const now = () => clock;
const later = (ms: number) => void (clock = new Date(clock.getTime() + ms));

beforeAll(async () => void (handle = await openLocalDb()), 30_000);
afterAll(() => handle.close());
beforeEach(async () => {
  clock = new Date();
  scope = await addUser(handle.db);
});

/** Answers with the given results in order, and remembers every call. */
function fake(...results: (PublishResult | Error)[]) {
  const calls: PublishInput[] = [];
  const publisher: LinkedInPublisher = {
    publish: async (input) => {
      calls.push(input);
      const result = results.shift() ?? { kind: "published", externalId: `id-${calls.length}` };
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { calls, publisher };
}
const publish = (publisher: LinkedInPublisher, postId: string) =>
  publishDuePost({ db: handle.db, publishers: { mock: publisher }, now }, postId);
const state = async (postId: string) => ({
  post: (await scope.posts.get(postId))?.status,
  publication: (await scope.publications.latest(postId))?.state,
});
const isDue = async (postId: string) => (await system.duePostIds(handle.db, clock)).includes(postId);
const unknown: PublishResult = { kind: "unknown", code: "timeout" };
const busy: PublishResult = { kind: "retry", code: "rate_limited" };

describe("sending", () => {
  it("publishes approved content once, and saves the attempt before the call", async () => {
    const post = await approvedPost(scope, "Exactly this", clock);
    let during: unknown;
    const calls: string[] = [];
    const publisher: LinkedInPublisher = {
      publish: async ({ body }) => {
        calls.push(body);
        const publication = await scope.publications.latest(post.id);
        during = [publication?.state, (await scope.publications.attempts(publication!.id)).map((a) => a.outcome)];
        return { kind: "published", externalId: "urn:1" };
      },
    };
    expect(await isDue(post.id)).toBe(true);
    expect(await publish(publisher, post.id)).toBe("published");
    expect(during).toEqual(["sending", ["started"]]);
    expect(await state(post.id)).toEqual({ post: "published", publication: "published" });
    expect(await publish(publisher, post.id)).toBe("skipped");
    expect(calls).toEqual(["Exactly this"]);
    expect(await isDue(post.id)).toBe(false);
  });

  it("sends only once when several workers take the same job together", async () => {
    const post = await approvedPost(scope, "Once", clock);
    const { calls, publisher } = fake();
    const results = await Promise.all(Array.from({ length: 5 }, () => publish(publisher, post.id)));
    expect(results.filter((r) => r === "published")).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  it("does not send early", async () => {
    const post = await approvedPost(scope, "Later", new Date(clock.getTime() + 60_000));
    const { calls, publisher } = fake();
    expect(await isDue(post.id)).toBe(false);
    expect(await publish(publisher, post.id)).toBe("skipped");
    later(61_000);
    expect(await isDue(post.id)).toBe(true);
    expect(await publish(publisher, post.id)).toBe("published");
    expect(calls).toHaveLength(1);
  });

  it("never sends content that differs from what was approved", async () => {
    const { calls, publisher } = fake();
    const swapped = await approvedPost(scope, "With image", clock);
    const file = { kind: "image", origin: "upload", mimeType: "image/png", sizeBytes: 1, altText: "", pages: 1, spec: null } as const;
    await scope.media.attach(swapped.id, { ...file, sha256: "other", storageKey: crypto.randomUUID() });
    expect(await publish(publisher, swapped.id)).toBe("approval_missing");
    const changes = [{ body: "Changed behind our back" }, { targetAccount: "someone-else" }, { provider: "official" as const }];
    for (const change of changes) {
      const post = await approvedPost(scope, "Approved text", clock);
      await handle.db.update(schema.post).set(change).where(eq(schema.post.id, post.id));
      expect(await publish(publisher, post.id)).toBe("approval_missing");
      expect((await state(post.id)).post).toBe("pending_approval");
    }
    expect(calls).toHaveLength(0);
  });

  it("never sends a scheduled post without an approval", async () => {
    const post = await approvedPost(scope, "x", clock);
    await scope.approvals.revoke("post", post.id);
    const { calls, publisher } = fake();
    expect(await publish(publisher, post.id)).toBe("approval_missing");
    expect(calls).toHaveLength(0);
  });

  // The demo account is covered in real-publishing.test.ts. The database already refuses such a post.
  it("refuses real publishing when it is turned off, with and without an official publisher", async () => {
    const official = fake();
    for (const [user, publishers] of [
      [scope, { mock: mockLinkedIn() }],
      [await addUser(handle.db), { mock: mockLinkedIn(), official: official.publisher }],
    ] as const) {
      const post = await approvedPost(user, "Real?", clock);
      await handle.db.update(schema.post).set({ provider: "official" }).where(eq(schema.post.id, post.id));
      const changed = (await user.posts.get(post.id))!;
      await user.approvals.revoke("post", post.id);
      await user.approvals.grant("post", post.id, postHash(changed));
      expect(await publishDuePost({ db: handle.db, publishers, now }, post.id)).toBe("rejected");
      expect(await user.publications.latest(post.id)).toMatchObject({ state: "failed", errorCode: "official_disabled" });
    }
    expect(official.calls).toHaveLength(0);
  });
});

describe("failures", () => {
  it("waits as long as LinkedIn asks after a 429, then publishes", async () => {
    const post = await approvedPost(scope, "Busy", clock);
    const { calls, publisher } = fake({ kind: "retry", code: "rate_limited", retryAfterMs: 600_000 });
    await publish(publisher, post.id);
    expect(await state(post.id)).toEqual({ post: "scheduled", publication: "pending" });
    later(599_000);
    expect(await isDue(post.id)).toBe(false);
    expect(await publish(publisher, post.id)).toBe("skipped");
    later(122_000);
    expect(await isDue(post.id)).toBe(true);
    expect(await publish(publisher, post.id)).toBe("published");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.publicationId).toBe(calls[1]?.publicationId);
  });

  it("gives up after a fixed number of tries", async () => {
    const post = await approvedPost(scope, "Always busy", clock);
    const { calls, publisher } = fake(...Array.from({ length: 9 }, () => busy));
    for (let i = 0; i < 9; i += 1) {
      await publish(publisher, post.id);
      later(3_600_000);
    }
    expect(calls).toHaveLength(MAX_TRIES);
    expect(await state(post.id)).toEqual({ post: "failed", publication: "failed" });
  });

  it("waits longer each time, with some randomness", () => {
    expect([1, 2, 3, 4].map((n) => retryDelayMs(n, 0, () => 0))).toEqual([60_000, 120_000, 240_000, 480_000]);
    expect(retryDelayMs(1, 0, () => 1)).toBe(72_000);
    expect(retryDelayMs(1, 900_000, () => 0)).toBe(900_000);
  });

  it("fails at once when the content is refused, and can be tried again by the user", async () => {
    const post = await approvedPost(scope, "Refused", clock);
    const { calls, publisher } = fake({ kind: "rejected", code: "content_rejected" });
    await publish(publisher, post.id);
    later(3_600_000);
    expect(await isDue(post.id)).toBe(false);
    await retryPost(scope, post.id, clock);
    expect(await publish(publisher, post.id)).toBe("published");
    expect(calls).toHaveLength(2);
    expect((await scope.publications.attempts(calls[0]!.publicationId)).map((a) => a.outcome)).toEqual(["rejected", "published"]);
  });
});

describe("unknown outcomes", () => {
  it.each([
    ["a timeout", unknown],
    ["an error during the call", new Error("socket hang up")],
  ])("never sends again automatically after %s", async (_name, result) => {
    const post = await approvedPost(scope, "Maybe sent", clock);
    const { calls, publisher } = fake(result);
    await publish(publisher, post.id);
    expect(await state(post.id)).toEqual({ post: "failed", publication: "unknown" });
    later(86_400_000);
    expect(await isDue(post.id)).toBe(false);
    expect(await publish(publisher, post.id)).toBe("skipped");
    expect(calls).toHaveLength(1);
  });

  it("treats a worker crash during sending as unknown", async () => {
    const post = await approvedPost(scope, "Crash", clock);
    // The call never returns, like a process that dies in the middle.
    let started = () => {};
    const sending = new Promise<void>((resolve) => (started = resolve));
    let answer: (result: PublishResult) => void = () => {};
    const calls: string[] = [];
    const dying: LinkedInPublisher = {
      publish: ({ body }) =>
        new Promise((resolve) => {
          calls.push(body);
          answer = resolve;
          started();
        }),
    };
    const crashed = publish(dying, post.id);
    await sending;

    later(INTERRUPTED_AFTER_MS - 1_000);
    expect(await publish(dying, post.id)).toBe("skipped");
    await recoverInterrupted({ db: handle.db, now });
    expect((await state(post.id)).publication).toBe("sending");

    later(2_000);
    await recoverInterrupted({ db: handle.db, now });
    expect(await state(post.id)).toEqual({ post: "failed", publication: "unknown" });
    expect(await isDue(post.id)).toBe(false);
    expect(calls).toHaveLength(1);

    // A very late success is still recorded, so the user does not post twice.
    answer({ kind: "published", externalId: "late" });
    await crashed;
    expect(await state(post.id)).toEqual({ post: "published", publication: "published" });
  });

  it("refuses retry and edit until the user has checked LinkedIn", async () => {
    const post = await approvedPost(scope, "Check me", clock);
    const { calls, publisher } = fake(unknown);
    await publish(publisher, post.id);
    const failed = (await scope.posts.get(post.id))!;
    await expect(retryPost(scope, post.id, clock)).rejects.toThrow("Check there first");
    await expect(editPost(scope, post.id, { body: "New", revision: failed.revision })).rejects.toThrow("Check there first");

    await resolveUnknown(scope, post.id, false, clock);
    expect(await scope.publications.latest(post.id)).toMatchObject({ state: "failed", checkedByUserAt: clock });
    expect((await scope.audit.list()).map((e) => e.action)).toContain("post_confirmed_not_on_linkedin");
    await retryPost(scope, post.id, clock);
    expect(await publish(publisher, post.id)).toBe("published");
    expect(calls).toHaveLength(2);
  });

  it("marks the post as published when the user found it", async () => {
    const post = await approvedPost(scope, "Found", clock);
    const { calls, publisher } = fake(unknown);
    await publish(publisher, post.id);
    await resolveUnknown(scope, post.id, true, clock);
    expect(await state(post.id)).toEqual({ post: "published", publication: "published" });
    await expect(retryPost(scope, post.id, clock)).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
});

describe("changes while publishing", () => {
  it("does not delete a post with an unknown outcome before the user has checked LinkedIn", async () => {
    const post = await approvedPost(scope, "Maybe sent", clock);
    await publish(fake(unknown).publisher, post.id);
    await expect(deletePost(scope, post.id)).rejects.toThrow("Check there first");
    expect(await state(post.id)).toEqual({ post: "failed", publication: "unknown" });
    await resolveUnknown(scope, post.id, false, clock);
    await deletePost(scope, post.id);
    expect(await scope.posts.get(post.id)).toBeNull();
  });

  it("does not allow changes to a post that is being sent", async () => {
    const post = await approvedPost(scope, "Hands off", clock);
    const refusals: string[] = [];
    const publisher: LinkedInPublisher = {
      publish: async () => {
        for (const action of [
          () => editPost(scope, post.id, { body: "New", revision: post.revision }),
          () => unschedulePost(scope, post.id),
          () => deletePost(scope, post.id),
        ]) {
          await action().catch((error: Error) => refusals.push(error.message));
        }
        return { kind: "published", externalId: "1" };
      },
    };
    expect(await publish(publisher, post.id)).toBe("published");
    expect(refusals).toHaveLength(3);
    expect(new Set(refusals).size).toBe(1);
    expect(refusals[0]).toContain("being published right now");
  });

  it("drops a planned retry when the text is edited, and sends only the new text", async () => {
    const post = await approvedPost(scope, "Old text", clock);
    const { calls, publisher } = fake(busy);
    await publish(publisher, post.id);
    const waiting = (await scope.posts.get(post.id))!;
    const edited = await editPost(scope, post.id, { body: "New text", revision: waiting.revision });
    expect((await state(post.id)).publication).toBe("cancelled");
    later(3_600_000);
    expect(await isDue(post.id)).toBe(false);
    expect(await publish(publisher, post.id)).toBe("skipped");

    await approvePost(scope, post.id, { contentHash: postHash(edited), localTime: null }, clock);
    expect(await publish(publisher, post.id)).toBe("published");
    expect(calls.map((c) => c.body)).toEqual(["Old text", "New text"]);
  });
});

describe("alerts", () => {
  const outbox: Email[] = [];
  const alerts = () => ({
    db: handle.db,
    to: "ops@example.com",
    appUrl: "https://app.test",
    now,
    email: { send: async (email: Email) => void outbox.push(email) },
  });
  beforeEach(async () => {
    outbox.length = 0;
    await handle.db.delete(schema.alertLog);
  });
  const failPost = async (result: PublishResult) => {
    const post = await approvedPost(scope, "Confidential plan", clock);
    await publish(fake(result).publisher, post.id);
  };

  it("reports a failed and an unknown publication once, without private content", async () => {
    await failPost({ kind: "rejected", code: "content_rejected" });
    await failPost(unknown);
    await sendPublicationAlerts(alerts());
    await sendPublicationAlerts(alerts());
    expect(outbox).toHaveLength(2);
    const text = JSON.stringify(outbox);
    expect(text).toContain("unknown outcome");
    for (const secret of ["Confidential", "Test", scope.userId, "content_rejected"]) expect(text).not.toContain(secret);
  });

  it("sends an alert again later if the email service fails", async () => {
    await failPost(unknown);
    const broken = { ...alerts(), email: { send: async () => Promise.reject(new Error("down")) } };
    await expect(sendPublicationAlerts(broken)).rejects.toThrow();
    await sendPublicationAlerts(alerts());
    expect(outbox).toHaveLength(1);
  });

  it("sends at most ten an hour, then one summary", async () => {
    const add = (from: number, to: number) =>
      handle.db.insert(schema.alertLog).values(
        Array.from({ length: to - from }, (_, i) => ({
          kind: "publication_failed" as const,
          key: `k${from + i}`,
          reference: `r${from + i}`,
          createdAt: new Date(clock.getTime() + from + i),
        })),
      );
    await add(0, 25);
    await sendPublicationAlerts(alerts());
    expect(outbox).toHaveLength(11);
    expect(outbox.at(-1)?.subject).toContain("15 more");
    await add(25, 30);
    await sendPublicationAlerts(alerts());
    expect(outbox).toHaveLength(11);
    later(3_700_000);
    await sendPublicationAlerts(alerts());
    expect(outbox).toHaveLength(16);
  });

  it("sends at most forty a day, and still sends summaries", async () => {
    for (let hour = 0; hour < 6; hour += 1) {
      await handle.db.insert(schema.alertLog).values(
        Array.from({ length: 10 }, (_, i) => ({ kind: "publication_failed" as const, key: `d${hour}-${i}`, reference: "r", createdAt: clock })),
      );
      await sendPublicationAlerts(alerts());
      later(3_700_000);
    }
    const summaries = outbox.filter((mail) => mail.subject.includes("more publications"));
    expect(outbox.length - summaries.length).toBe(40);
    expect(summaries).toHaveLength(2);
  });

  it("sends nothing about simulated failures in the demo account", async () => {
    const demo = await addUser(handle.db, true);
    const post = await approvedPost(demo, "Demo #mock-fail", clock);
    await publishDuePost({ db: handle.db, publishers: { mock: mockLinkedIn() }, now }, post.id);
    expect((await demo.posts.get(post.id))?.status).toBe("failed");
    await sendPublicationAlerts(alerts());
    expect(outbox).toHaveLength(0);
  });

  it("reports a stopped worker, repeats after six hours, and reports recovery once", async () => {
    const started = new Date(clock.getTime() - 3_600_000);
    const check = () => checkWorker(alerts(), started);
    await recordHeartbeat(handle.db, "worker", clock);
    await check();
    expect(outbox).toHaveLength(0);
    later(4 * 60_000);
    await check();
    await check();
    later(5 * 3_600_000);
    await check();
    expect(outbox).toHaveLength(1);
    later(2 * 3_600_000);
    await check();
    expect(outbox).toHaveLength(2);
    later(60_000);
    await recordHeartbeat(handle.db, "worker", clock);
    await check();
    await check();
    expect(outbox.map((m) => m.subject)).toEqual([
      "[APEX] The worker has stopped",
      "[APEX] The worker has stopped",
      "[APEX] The worker is running again",
    ]);
  });
});
