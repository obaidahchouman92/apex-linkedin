import { type DbHandle, schema, type UserScope } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { type EngagementProvider, mockEngagement, mockLinkedIn } from "@apex/integrations";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addPastedPost, approveReply, discardReply, loadEngagement, replyHash, saveReply, sendReply } from "./engagement.ts";
import { publishDuePost } from "./publishing.ts";
import { addUser, approvedPost, publishForReal } from "./test-users.ts";

let handle: DbHandle;
let scope: UserScope;
let sent: string[];
const provider: EngagementProvider = {
  ...mockEngagement(),
  send: async ({ draftId, body }) => (sent.push(body), { externalId: `mock-${draftId}` }),
};

beforeAll(async () => void (handle = await openLocalDb()), 30_000);
afterAll(() => handle.close());
beforeEach(async () => {
  scope = await addUser(handle.db);
  sent = [];
  await loadEngagement(scope, provider);
});

const first = async () => (await scope.engagement.list({ offset: 0 })).rows[0]!.item.id;
const write = (id: string, body = "Thank you", revision = 0) => saveReply(scope, id, { body, revision }, "ai");
const hashOf = async (id: string) => {
  const { item, draft } = (await scope.engagement.get(id))!;
  return replyHash(item, draft!);
};

describe("sample comments", () => {
  const comments = async () => (await scope.engagement.list({ kind: "comment", offset: 0 })).rows.map((row) => row.item);

  it("appear only on simulated posts, never on posts that are really on LinkedIn", async () => {
    const simulated = await approvedPost(scope, "Simulated");
    await publishDuePost({ db: handle.db, publishers: { mock: mockLinkedIn() } }, simulated.id);
    // More real posts than one page, so they cannot push the simulated one out. Copies, because publishing each one is slow.
    const { body, status, provider: target, targetAccount } = (await scope.posts.get(await publishForReal(handle.db, scope, "Real")))!;
    const copy = { userId: scope.userId, body, status, provider: target, targetAccount, updatedAt: new Date(Date.now() + 1_000) };
    await handle.db.insert(schema.post).values(Array.from({ length: 20 }, () => copy));
    expect((await scope.posts.list({ status: "published", provider: "official", offset: 0 })).total).toBe(21);
    expect(await loadEngagement(scope, provider)).toBe(2);
    expect((await comments()).map((item) => item.postId)).toEqual([simulated.id, simulated.id]);
  });

  it("that an earlier version put on a real post are hidden and cannot be answered", async () => {
    const real = await publishForReal(handle.db, scope, "Real");
    const [sample] = (await provider.fetch([real], new Date())).filter((item) => item.kind === "comment");
    const before = (await scope.engagement.list({ offset: 0 })).total;
    await scope.engagement.add([{ ...sample!, source: "mock" }]);
    expect(await comments()).toEqual([]);
    expect((await scope.engagement.list({ offset: 0 })).total).toBe(before);
    const [row] = await handle.db.select().from(schema.engagementItem).where(eq(schema.engagementItem.postId, real));
    expect(await scope.engagement.get(row!.id)).toBeNull();
    await expect(write(row!.id)).rejects.toThrow("does not exist");
  });
});

describe("approval of answers", () => {
  it("never sends without an approval", async () => {
    const id = await first();
    await expect(sendReply(scope, provider, id)).rejects.toThrow("needs your approval");
    await write(id);
    await expect(sendReply(scope, provider, id)).rejects.toThrow("needs your approval");
    expect(sent).toEqual([]);
  });

  it("sends exactly the approved text, once", async () => {
    const id = await first();
    await write(id);
    await approveReply(scope, id, await hashOf(id));
    const results = await Promise.allSettled([sendReply(scope, provider, id), sendReply(scope, provider, id)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(sent).toEqual(["Thank you"]);
    expect((await scope.engagement.get(id))!.draft).toMatchObject({ status: "sent", externalId: expect.stringMatching(/^mock-/) });
    await expect(write(id, "Another text", 2)).rejects.toThrow("already sent");
    await expect(discardReply(scope, id)).rejects.toThrow("already sent");
  });

  it("cancels the approval when the text changes", async () => {
    const id = await first();
    await write(id);
    const hash = await hashOf(id);
    await approveReply(scope, id, hash);
    await saveReply(scope, id, { body: "Changed", revision: 1 });
    await expect(sendReply(scope, provider, id)).rejects.toThrow("needs your approval");
    await expect(approveReply(scope, id, hash)).rejects.toThrow("changed since you opened it");
    expect(sent).toEqual([]);
  });

  it("does not bring an approval back when the text is changed back", async () => {
    const id = await first();
    await write(id);
    await approveReply(scope, id, await hashOf(id));
    await saveReply(scope, id, { body: "Changed", revision: 1 });
    await saveReply(scope, id, { body: "Thank you", revision: 2 });
    await expect(sendReply(scope, provider, id)).rejects.toThrow("needs your approval");
  });

  it("notices text that was changed behind the approval", async () => {
    const id = await first();
    await write(id);
    await approveReply(scope, id, await hashOf(id));
    await handle.db.update(schema.engagementDraft).set({ body: "Tampered" }).where(eq(schema.engagementDraft.itemId, id));
    await expect(sendReply(scope, provider, id)).rejects.toThrow("needs your approval");
    expect(sent).toEqual([]);
  });

  it("does not accept the approval of another answer with the same text", async () => {
    const [one, two] = (await scope.engagement.list({ offset: 0 })).rows.map((row) => row.item.id) as [string, string];
    await write(one);
    await write(two);
    await expect(approveReply(scope, two, await hashOf(one))).rejects.toThrow("changed since you opened it");
  });

  it("refuses to overwrite a newer version", async () => {
    const id = await first();
    await write(id);
    await expect(write(id, "Old tab", 0)).rejects.toThrow("changed since you opened it");
    await discardReply(scope, id);
    expect((await scope.engagement.get(id))!.draft).toBeNull();
  });
});

describe("activity", () => {
  it("loads samples once and labels their source", async () => {
    const before = await scope.engagement.list({ offset: 0 });
    expect(new Set(before.rows.map((row) => row.item.source))).toEqual(new Set(["mock"]));
    expect(await loadEngagement(scope, provider)).toBe(0);
    await addPastedPost(scope, { authorName: "Someone", content: "A post" });
    const pasted = (await scope.engagement.list({ kind: "external_post", offset: 0 })).rows[0]!.item;
    expect(pasted).toMatchObject({ source: "pasted", content: "A post" });
  });

  it("keeps users apart", async () => {
    const id = await first();
    await write(id);
    const hash = await hashOf(id);
    const other = await addUser(handle.db);
    expect((await other.engagement.list({ offset: 0 })).total).toBe(0);
    expect(await other.engagement.get(id)).toBeNull();
    for (const attempt of [
      () => saveReply(other, id, { body: "x", revision: 1 }),
      () => approveReply(other, id, hash),
      () => sendReply(other, provider, id),
      () => discardReply(other, id),
    ]) {
      await expect(attempt()).rejects.toThrow("does not exist");
    }
    expect((await scope.engagement.get(id))!.draft!.body).toBe("Thank you");
  });
});
