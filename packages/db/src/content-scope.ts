import type { BrandProfile, KnowledgeInput, KnowledgeType, PostProvider, PostStatus } from "@apex/shared";
import { and, asc, desc, eq, getTableColumns, gte, ilike, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Db } from "./client.ts";
import {
  alertLog,
  type ApprovalItem,
  approval,
  brandProfile,
  knowledgeEntry,
  mediaAsset,
  post,
  postMedia,
  postVersion,
  publication,
  publicationAttempt,
  source,
  user,
} from "./schema.ts";

export const PAGE_SIZE = 20;
type PostRow = typeof post.$inferSelect;
export type Media = typeof mediaAsset.$inferSelect;
export type Source = typeof source.$inferSelect;
export type Post = PostRow & { media: Media | null };
export type Publication = typeof publication.$inferSelect;
export type Attempt = typeof publicationAttempt.$inferSelect;
type PublicationChange = Partial<Omit<Publication, "id" | "userId" | "postId" | "approvalId" | "createdAt">>;
type PostChange = Partial<Pick<Post, "body" | "status" | "origin" | "scheduledAt" | "rejectionReason" | "provider" | "targetAccount">>;

const brandColumns = {
  biography: brandProfile.biography,
  background: brandProfile.background,
  audience: brandProfile.audience,
  idealCustomer: brandProfile.idealCustomer,
  tone: brandProfile.tone,
  writingStyle: brandProfile.writingStyle,
  guidelines: brandProfile.guidelines,
  preferredWording: brandProfile.preferredWording,
  pillars: brandProfile.pillars,
  topics: brandProfile.topics,
  coreMessages: brandProfile.coreMessages,
  restrictedTopics: brandProfile.restrictedTopics,
  callsToAction: brandProfile.callsToAction,
};

/** Matches whole words in any form ("scaling" finds "scale"), and also parts of words. */
function matches(q: string | undefined, search: PgColumn, ...columns: PgColumn[]) {
  if (!q) return undefined;
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return or(sql`${search} @@ websearch_to_tsquery('english', ${q})`, ...columns.map((column) => ilike(column, pattern)));
}

/** Brand, knowledge, posts and approvals of one user. Part of `userScope`. */
export function contentScope(db: Db, userId: string) {
  const ownPost = (id: string) => and(eq(post.userId, userId), eq(post.id, id));
  const ownSource = (id: string) => and(eq(source.userId, userId), eq(source.id, id));

  /** Adds the attached file to each post. */
  async function withMedia(rows: PostRow[]): Promise<Post[]> {
    if (rows.length === 0) return [];
    const found = await db
      .select({ postId: postMedia.postId, media: getTableColumns(mediaAsset) })
      .from(postMedia)
      .innerJoin(mediaAsset, and(eq(mediaAsset.userId, postMedia.userId), eq(mediaAsset.id, postMedia.mediaId)))
      .where(and(eq(postMedia.userId, userId), inArray(postMedia.postId, rows.map((row) => row.id))));
    const byPost = new Map(found.map((row) => [row.postId, row.media]));
    return rows.map((row) => ({ ...row, media: byPost.get(row.id) ?? null }));
  }
  const ownEntry = (id: string) => and(eq(knowledgeEntry.userId, userId), eq(knowledgeEntry.id, id));

  return {
    brand: {
      get: async (): Promise<BrandProfile | null> => {
        const [row] = await db.select(brandColumns).from(brandProfile).where(eq(brandProfile.userId, userId));
        return row ?? null;
      },
      save: async (input: BrandProfile) => {
        const values = { ...input, updatedAt: new Date() };
        await db
          .insert(brandProfile)
          .values({ ...values, userId })
          .onConflictDoUpdate({ target: brandProfile.userId, set: values });
      },
    },

    knowledge: {
      list: async (filter: { q?: string | undefined; type?: KnowledgeType | undefined; offset: number }) => {
        const where = and(
          eq(knowledgeEntry.userId, userId),
          filter.type && eq(knowledgeEntry.type, filter.type),
          matches(filter.q, knowledgeEntry.search, knowledgeEntry.title, knowledgeEntry.content),
        );
        const rows = await db
          .select({
            id: knowledgeEntry.id,
            type: knowledgeEntry.type,
            title: knowledgeEntry.title,
            content: knowledgeEntry.content,
            updatedAt: knowledgeEntry.updatedAt,
          })
          .from(knowledgeEntry)
          .where(where)
          .orderBy(desc(knowledgeEntry.updatedAt), desc(knowledgeEntry.id))
          .limit(PAGE_SIZE)
          .offset(filter.offset);
        return { rows, total: await db.$count(knowledgeEntry, where) };
      },
      /** The entries that share the most words with a text, or the newest ones when nothing matches. */
      relevant: async (words: string, limit: number) => {
        const columns = { id: knowledgeEntry.id, type: knowledgeEntry.type, title: knowledgeEntry.title, content: knowledgeEntry.content };
        // Any shared word counts. PostgreSQL quotes the words itself, so they cannot change the query.
        const query = sql`(select string_agg(quote_literal(word), ' | ')::tsquery
          from unnest(tsvector_to_array(to_tsvector('english', ${words.replaceAll("\\", " ")}))) word)`;
        const own = eq(knowledgeEntry.userId, userId);
        const found = await db
          .select(columns)
          .from(knowledgeEntry)
          .where(and(own, sql`${knowledgeEntry.search} @@ ${query}`))
          .orderBy(sql`ts_rank(${knowledgeEntry.search}, ${query}) desc`)
          .limit(limit);
        if (found.length > 0) return found;
        return db.select(columns).from(knowledgeEntry).where(own).orderBy(desc(knowledgeEntry.updatedAt)).limit(limit);
      },
      create: async (input: KnowledgeInput) => {
        const [row] = await db
          .insert(knowledgeEntry)
          .values({ ...input, userId })
          .returning({ id: knowledgeEntry.id });
        return row!.id;
      },
      update: async (id: string, input: KnowledgeInput) => {
        const rows = await db
          .update(knowledgeEntry)
          .set({ ...input, updatedAt: new Date() })
          .where(ownEntry(id))
          .returning({ id: knowledgeEntry.id });
        return rows.length > 0;
      },
      remove: async (id: string) =>
        (await db.delete(knowledgeEntry).where(ownEntry(id)).returning({ id: knowledgeEntry.id })).length > 0,
    },

    sources: {
      list: (): Promise<Source[]> =>
        db.select().from(source).where(eq(source.userId, userId)).orderBy(desc(source.createdAt)).limit(50),
      byIds: (ids: string[]): Promise<Source[]> =>
        ids.length ? db.select().from(source).where(and(eq(source.userId, userId), inArray(source.id, ids))) : Promise.resolve([]),
      create: async (values: Pick<Source, "type" | "title" | "content"> & { url?: string }): Promise<Source> =>
        (await db.insert(source).values({ ...values, userId }).returning())[0]!,
      update: async (id: string, values: Pick<Source, "title" | "content">): Promise<Source | null> =>
        (await db.update(source).set(values).where(ownSource(id)).returning())[0] ?? null,
      remove: async (id: string) => (await db.delete(source).where(ownSource(id)).returning({ id: source.id })).length > 0,
    },

    media: {
      get: async (id: string): Promise<Media | null> =>
        (await db.select().from(mediaAsset).where(and(eq(mediaAsset.userId, userId), eq(mediaAsset.id, id))))[0] ?? null,
      /** Creates the file record and puts it on the post in one step. */
      attach: async (postId: string, values: Omit<Media, "id" | "userId" | "createdAt">) => {
        const [row] = await db.insert(mediaAsset).values({ ...values, userId }).returning({ id: mediaAsset.id });
        await db.insert(postMedia).values({ userId, postId, mediaId: row!.id });
      },
      remove: async (id: string) =>
        void (await db.delete(mediaAsset).where(and(eq(mediaAsset.userId, userId), eq(mediaAsset.id, id)))),
    },

    posts: {
      list: async (filter: { q?: string | undefined; status?: PostStatus | undefined; provider?: PostProvider; offset: number }) => {
        const where = and(
          eq(post.userId, userId),
          filter.status && eq(post.status, filter.status),
          filter.provider && eq(post.provider, filter.provider),
          matches(filter.q, post.search, post.body),
        );
        const rows = await db
          .select()
          .from(post)
          .where(where)
          .orderBy(desc(post.updatedAt), desc(post.id))
          .limit(PAGE_SIZE)
          .offset(filter.offset);
        return { rows: await withMedia(rows), total: await db.$count(post, where) };
      },
      /** Posts with a time in this range, except drafts and posts that wait for approval. */
      between: async (from: Date, to: Date): Promise<Post[]> => {
        const rows = await db
          .select()
          .from(post)
          .where(
            and(
              eq(post.userId, userId),
              gte(post.scheduledAt, from),
              lt(post.scheduledAt, to),
              sql`${post.status} in ('scheduled', 'published', 'failed')`,
            ),
          )
          .orderBy(asc(post.scheduledAt));
        return withMedia(rows);
      },
      get: async (id: string): Promise<Post | null> =>
        (await withMedia(await db.select().from(post).where(ownPost(id))))[0] ?? null,
      /** Unpublished posts that are meant for the real LinkedIn. */
      officialIds: async (): Promise<string[]> =>
        (
          await db
            .select({ id: post.id })
            .from(post)
            .where(and(eq(post.userId, userId), eq(post.provider, "official"), ne(post.status, "published")))
        ).map((row) => row.id),
      /** Reads the post and makes other changes to it wait until this transaction ends. */
      lock: async (id: string): Promise<Post | null> =>
        (await withMedia(await db.select().from(post).where(ownPost(id)).for("update")))[0] ?? null,
      create: async (values: Pick<Post, "body" | "origin" | "status">): Promise<Post> => ({
        ...(await db.insert(post).values({ ...values, userId }).returning())[0]!,
        media: null,
      }),
      update: async (id: string, change: PostChange): Promise<Post | null> =>
        (
          await withMedia(
            await db
              .update(post)
              .set({ ...change, revision: sql`${post.revision} + 1`, updatedAt: new Date() })
              .where(ownPost(id))
              .returning(),
          )
        )[0] ?? null,
      remove: async (id: string) => void (await db.delete(post).where(ownPost(id))),
      addVersion: async (postId: string, body: string, origin: "manual" | "ai") =>
        // The exact clock time, so several versions saved together keep their order.
        void (await db.insert(postVersion).values({ userId, postId, body, origin, createdAt: sql`clock_timestamp()` })),
      versions: (postId: string) =>
        db
          .select({
            id: postVersion.id,
            body: postVersion.body,
            origin: postVersion.origin,
            createdAt: postVersion.createdAt,
          })
          .from(postVersion)
          .where(and(eq(postVersion.userId, userId), eq(postVersion.postId, postId)))
          .orderBy(desc(postVersion.createdAt))
          .limit(50),
    },

    publications: {
      latest: async (postId: string): Promise<Publication | null> =>
        (
          await db
            .select()
            .from(publication)
            .where(and(eq(publication.userId, userId), eq(publication.postId, postId)))
            .orderBy(desc(publication.createdAt))
            .limit(1)
        )[0] ?? null,
      byApproval: async (approvalId: string): Promise<Publication | null> =>
        (
          await db
            .select()
            .from(publication)
            .where(and(eq(publication.userId, userId), eq(publication.approvalId, approvalId)))
        )[0] ?? null,
      create: async (
        values: Pick<Publication, "postId" | "approvalId" | "contentHash" | "provider" | "targetAccount" | "state">,
      ): Promise<Publication> => (await db.insert(publication).values({ ...values, userId }).returning())[0]!,
      update: async (id: string, change: PublicationChange) =>
        void (await db.update(publication).set(change).where(ownPublication(id))),
      get: async (id: string): Promise<Publication | null> =>
        (await db.select().from(publication).where(ownPublication(id)))[0] ?? null,
      /** Called when an approval is cancelled. A planned retry of the old content must not happen. */
      cancelPending: async (postId: string) =>
        void (await db
          .update(publication)
          .set({ state: "cancelled", nextAttemptAt: null })
          .where(
            and(eq(publication.userId, userId), eq(publication.postId, postId), eq(publication.state, "pending")),
          )),
      startAttempt: async (publicationId: string, number: number) =>
        (
          await db
            .insert(publicationAttempt)
            .values({ userId, publicationId, number, outcome: "started" })
            .returning({ id: publicationAttempt.id })
        )[0]!.id,
      finishAttempt: async (publicationId: string, number: number, change: Pick<Attempt, "outcome" | "errorCode">) =>
        void (await db
          .update(publicationAttempt)
          .set({ ...change, finishedAt: new Date() })
          .where(
            and(
              eq(publicationAttempt.userId, userId),
              eq(publicationAttempt.publicationId, publicationId),
              eq(publicationAttempt.number, number),
            ),
          )),
      attempts: (publicationId: string): Promise<Attempt[]> =>
        db
          .select()
          .from(publicationAttempt)
          .where(and(eq(publicationAttempt.userId, userId), eq(publicationAttempt.publicationId, publicationId)))
          .orderBy(asc(publicationAttempt.number)),
      /**
       * Saved with the outcome in one transaction, and emailed later by the worker.
       * The demo account only simulates posts, and its visitors must not be able to fill the operator's inbox.
       */
      raiseAlert: async (kind: "publication_failed" | "publication_unknown", publicationId: string) => {
        const [owner] = await db.select({ isDemo: user.isDemo }).from(user).where(eq(user.id, userId));
        if (!owner || owner.isDemo) return;
        await db
          .insert(alertLog)
          .values({ kind, key: `${kind}:${publicationId}`, reference: publicationId })
          .onConflictDoNothing();
      },
    },

    approvals: {
      active: async (itemType: ApprovalItem, itemId: string) => {
        const [row] = await db
          .select({ id: approval.id, contentHash: approval.contentHash, approvedAt: approval.approvedAt })
          .from(approval)
          .where(activeApproval(itemType, itemId));
        return row ?? null;
      },
      grant: async (itemType: ApprovalItem, itemId: string, contentHash: string) =>
        void (await db.insert(approval).values({ userId, itemType, itemId, contentHash })),
      revoke: async (itemType: ApprovalItem, itemId: string) =>
        void (await db.update(approval).set({ revokedAt: new Date() }).where(activeApproval(itemType, itemId))),
    },
  };

  function ownPublication(id: string) {
    return and(eq(publication.userId, userId), eq(publication.id, id));
  }

  function activeApproval(itemType: ApprovalItem, itemId: string) {
    return and(
      eq(approval.userId, userId),
      eq(approval.itemType, itemType),
      eq(approval.itemId, itemId),
      isNull(approval.revokedAt),
    );
  }
}
