import type { EngagementKind } from "@apex/shared";
import { and, desc, eq, isNull, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { PAGE_SIZE } from "./content-scope.ts";
import { engagementDraft, engagementItem, post } from "./schema.ts";

export type EngagementItem = typeof engagementItem.$inferSelect;
export type EngagementDraft = typeof engagementDraft.$inferSelect;
export type EngagementEntry = { item: EngagementItem; draft: EngagementDraft | null; postBody: string | null };
export type NewEngagementItem = Omit<EngagementItem, "id" | "userId">;

/** Comments, messages and the answers of one user. Part of `userScope`. */
export function engagementScope(db: Db, userId: string) {
  /** Comments are samples, so they stay hidden on posts that are really on LinkedIn. */
  const realPosts = db.select({ id: post.id }).from(post).where(and(eq(post.userId, userId), eq(post.provider, "official")));
  const own = and(eq(engagementItem.userId, userId), or(isNull(engagementItem.postId), notInArray(engagementItem.postId, realPosts)));
  const ownItem = (id: string) => and(own, eq(engagementItem.id, id));
  const ownDraft = (id: string) => and(eq(engagementDraft.userId, userId), eq(engagementDraft.id, id));
  const entries = () =>
    db
      .select({ item: engagementItem, draft: engagementDraft, postBody: post.body })
      .from(engagementItem)
      .leftJoin(engagementDraft, and(eq(engagementDraft.userId, engagementItem.userId), eq(engagementDraft.itemId, engagementItem.id)))
      .leftJoin(post, and(eq(post.userId, engagementItem.userId), eq(post.id, engagementItem.postId)));

  return {
    list: async (filter: { kind?: EngagementKind | undefined; offset: number }) => {
      const where = and(own, filter.kind && eq(engagementItem.kind, filter.kind));
      const rows: EngagementEntry[] = await entries()
        .where(where)
        .orderBy(desc(engagementItem.receivedAt), desc(engagementItem.id))
        .limit(PAGE_SIZE)
        .offset(filter.offset);
      return { rows, total: await db.$count(engagementItem, where) };
    },
    get: async (id: string): Promise<EngagementEntry | null> => (await entries().where(ownItem(id)))[0] ?? null,
    /** Makes other changes to this item and its answer wait until this transaction ends. */
    lock: async (id: string) =>
      (await db.select({ id: engagementItem.id }).from(engagementItem).where(ownItem(id)).for("update")).length > 0,
    /** Items that we already have are skipped. Returns how many were new. */
    add: async (items: NewEngagementItem[]) => {
      if (items.length === 0) return 0;
      const rows = items.map((item) => ({ ...item, userId }));
      return (await db.insert(engagementItem).values(rows).onConflictDoNothing().returning({ id: engagementItem.id })).length;
    },
    createDraft: async (itemId: string, values: Pick<EngagementDraft, "body" | "origin">) =>
      void (await db.insert(engagementDraft).values({ ...values, itemId, userId })),
    updateDraft: async (id: string, change: Partial<Pick<EngagementDraft, "body" | "origin" | "status" | "externalId" | "sentAt">>) =>
      void (await db
        .update(engagementDraft)
        .set({ ...change, revision: sql`${engagementDraft.revision} + 1`, updatedAt: new Date() })
        .where(ownDraft(id))),
    removeDraft: async (id: string) => void (await db.delete(engagementDraft).where(ownDraft(id))),
  };
}
