import type { PostProvider } from "@apex/shared";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, lte, max, min, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { type AlertKind, alertLog, post, postMetricSnapshot, publication, user } from "./schema.ts";

type PostOwner = { userId: string; isDemo: boolean; email: string; emailVerified: boolean; provider: PostProvider };

/**
 * Queries that are not tied to one signed-in user. Only the worker and the monitor use them.
 * They return IDs and counts, never content. Content is then read through `userScope` for the owner.
 */
export const system = {
  /** Scheduled posts whose time has come and that nobody is sending. This is also the recovery after Redis loses data. */
  duePostIds: async (db: Db, now: Date, limit = 100): Promise<string[]> => {
    const busy = sql`exists (
      select 1 from ${publication} where ${publication.postId} = ${post.id}
      and (${publication.state} = 'sending'
        or (${publication.state} = 'pending' and ${publication.nextAttemptAt} > ${now.toISOString()}::timestamptz))
    )`;
    const rows = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.status, "scheduled"), lte(post.scheduledAt, now), sql`not ${busy}`))
      .orderBy(asc(post.scheduledAt))
      .limit(limit);
    return rows.map((row) => row.id);
  },

  /** Posts that have been "sending" for too long, because a worker crashed. */
  interruptedPostIds: async (db: Db, startedBefore: Date): Promise<string[]> => {
    const rows = await db
      .select({ id: publication.postId })
      .from(publication)
      .where(and(eq(publication.state, "sending"), lt(publication.sendingSince, startedBefore)));
    return rows.map((row) => row.id);
  },

  /** The owner comes from the database, never from the job. */
  postOwner: async (db: Db, postId: string): Promise<PostOwner | null> => {
    const [row] = await db
      .select({ userId: post.userId, isDemo: user.isDemo, email: user.email, emailVerified: user.emailVerified, provider: post.provider })
      .from(post)
      .innerJoin(user, eq(user.id, post.userId))
      .where(eq(post.id, postId));
    return row ?? null;
  },

  /** Simulated posts published since then, with the owner's time zone and the first and last day that have numbers. */
  metricDays: (db: Db, since: Date) =>
    db
      .select({
        postId: publication.postId,
        publishedAt: publication.publishedAt,
        timeZone: user.timeZone,
        first: min(postMetricSnapshot.day),
        last: max(postMetricSnapshot.day),
      })
      .from(publication)
      .innerJoin(user, eq(user.id, publication.userId))
      .leftJoin(postMetricSnapshot, eq(postMetricSnapshot.postId, publication.postId))
      .where(and(eq(publication.state, "published"), eq(publication.provider, "mock"), gte(publication.publishedAt, since)))
      .groupBy(publication.id, user.id),

  alerts: {
    unsent: (db: Db) =>
      db
        .select({ id: alertLog.id, kind: alertLog.kind, reference: alertLog.reference, createdAt: alertLog.createdAt })
        .from(alertLog)
        .where(and(isNull(alertLog.sentAt), inArray(alertLog.kind, ["publication_failed", "publication_unknown"])))
        .orderBy(asc(alertLog.createdAt))
        .limit(500),
    countSentSince: async (db: Db, since: Date, summarized: boolean): Promise<number> => {
      const [row] = await db
        .select({ value: count() })
        .from(alertLog)
        .where(
          and(
            gt(alertLog.sentAt, since),
            eq(alertLog.summarized, summarized),
            inArray(alertLog.kind, ["publication_failed", "publication_unknown"]),
          ),
        );
      return row?.value ?? 0;
    },
    markSent: async (db: Db, ids: string[], at: Date, summarized: boolean) =>
      void (await db.update(alertLog).set({ sentAt: at, summarized }).where(inArray(alertLog.id, ids))),
    latestWorkerAlert: async (db: Db) => {
      const [row] = await db
        .select({ kind: alertLog.kind, sentAt: alertLog.sentAt })
        .from(alertLog)
        .where(inArray(alertLog.kind, ["worker_stopped", "worker_recovered"]))
        .orderBy(desc(alertLog.sentAt))
        .limit(1);
      return row ?? null;
    },
    recordWorkerAlert: async (db: Db, kind: AlertKind, at: Date) =>
      void (await db.insert(alertLog).values({ kind, key: `${kind}:${at.toISOString()}`, sentAt: at })),
  },
};
