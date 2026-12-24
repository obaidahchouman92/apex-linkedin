import type { Metrics, PostFormat, PostProvider } from "@apex/shared";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { mediaAsset, post, postMedia, postMetricSnapshot as snapshot, publication } from "./schema.ts";

type NewSnapshot = Omit<typeof snapshot.$inferSelect, "userId">;
const METRICS = ["impressions", "reactions", "comments", "shares"] as const;

/**
 * The numbers of one user's posts. Part of `userScope`.
 * All numbers are samples, so they count only for simulated posts, never for posts that are really on LinkedIn.
 */
export function analyticsScope(db: Db, userId: string) {
  const simulated = () =>
    db
      .select({ id: publication.postId })
      .from(publication)
      .where(and(eq(publication.userId, userId), eq(publication.state, "published"), eq(publication.provider, "mock")));

  /** Snapshots hold running totals. The difference to the day before is what happened on that day. */
  const gains = () => {
    const gain = (name: (typeof METRICS)[number]) =>
      sql<number>`${snapshot[name]} - lag(${snapshot[name]}, 1, 0) over (partition by ${snapshot.postId} order by ${snapshot.day})`.as(name);
    return db
      .select({
        postId: snapshot.postId,
        day: snapshot.day,
        impressions: gain("impressions"),
        reactions: gain("reactions"),
        comments: gain("comments"),
        shares: gain("shares"),
      })
      .from(snapshot)
      .where(and(eq(snapshot.userId, userId), inArray(snapshot.postId, simulated())))
      .as("gains");
  };
  const sums = (from: ReturnType<typeof gains>) => {
    const sum = (name: (typeof METRICS)[number]) => sql<number>`sum(${from[name]})`.mapWith(Number);
    return { impressions: sum("impressions"), reactions: sum("reactions"), comments: sum("comments"), shares: sum("shares") };
  };

  return {
    /** The activity of each day since `day`. Days without activity are missing. */
    daily: (day: string): Promise<(Metrics & { day: string })[]> => {
      const from = gains();
      return db.select({ day: from.day, ...sums(from) }).from(from).where(gte(from.day, day)).groupBy(from.day).orderBy(from.day);
    },

    /** The activity of each post since `day`, best first. */
    byPost: async (day: string): Promise<(Metrics & { id: string; format: PostFormat })[]> => {
      const from = gains();
      const engagement = sql`sum(${from.reactions} + ${from.comments} + ${from.shares})`;
      const rows = await db
        .select({ id: from.postId, format: mediaAsset.kind, ...sums(from) })
        .from(from)
        .leftJoin(postMedia, and(eq(postMedia.userId, userId), eq(postMedia.postId, from.postId)))
        .leftJoin(mediaAsset, and(eq(mediaAsset.userId, userId), eq(mediaAsset.id, postMedia.mediaId)))
        .where(gte(from.day, day))
        .groupBy(from.postId, mediaAsset.kind)
        .orderBy(desc(engagement), from.postId);
      return rows.map((row) => ({ ...row, format: row.format ?? "text" }));
    },

    published: async (since: Date): Promise<Record<PostProvider, number>> => {
      const rows = await db
        .select({ provider: publication.provider, posts: sql<number>`count(distinct ${publication.postId})`.mapWith(Number) })
        .from(publication)
        .where(and(eq(publication.userId, userId), eq(publication.state, "published"), gte(publication.publishedAt, since)))
        .groupBy(publication.provider);
      const count = (provider: PostProvider) => rows.find((row) => row.provider === provider)?.posts ?? 0;
      return { official: count("official"), mock: count("mock") };
    },

    /** The text and publication time of these posts. */
    details: (ids: string[]) =>
      ids.length === 0
        ? Promise.resolve([])
        : db
            .select({ id: post.id, body: post.body, publishedAt: publication.publishedAt })
            .from(post)
            .innerJoin(publication, and(eq(publication.userId, post.userId), eq(publication.postId, post.id), eq(publication.state, "published")))
            .where(and(eq(post.userId, userId), inArray(post.id, ids))),

    /** Replaces all numbers of one post, so no day from an earlier time zone stays behind. */
    replace: (postId: string, rows: Omit<NewSnapshot, "postId">[]) =>
      db.transaction(async (tx) => {
        await tx.delete(snapshot).where(and(eq(snapshot.userId, userId), eq(snapshot.postId, postId)));
        if (rows.length === 0) return;
        await tx
          .insert(snapshot)
          .values(rows.map((row) => ({ ...row, postId, userId })))
          .onConflictDoUpdate({
            target: [snapshot.postId, snapshot.day],
            set: Object.fromEntries(METRICS.map((name) => [name, sql.raw(`excluded.${name}`)])),
            setWhere: eq(snapshot.userId, userId),
          });
      }),
  };
}
