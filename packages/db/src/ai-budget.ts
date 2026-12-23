import { and, eq, gte, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { aiUsage } from "./schema.ts";

export type AiSpend = { userMicros: number; appMicros: number };
type Reservation = Pick<typeof aiUsage.$inferInsert, "userId" | "task" | "model" | "promptVersion" | "costMicros">;
type Caps = { userMicros: number; appMicros: number };

/** Any fixed number works. It names the lock that makes reservations wait for each other. */
const BUDGET_LOCK = 4_021_978;

async function spentSince(db: Db, userId: string, since: Date): Promise<AiSpend> {
  const [row] = await db
    .select({
      appMicros: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)::float8`,
      userMicros: sql<number>`coalesce(sum(${aiUsage.costMicros}) filter (where ${aiUsage.userId} = ${userId}), 0)::float8`,
    })
    .from(aiUsage)
    .where(gte(aiUsage.createdAt, since));
  return { appMicros: Number(row?.appMicros ?? 0), userMicros: Number(row?.userMicros ?? 0) };
}

/** Counts AI costs. The app total needs every user's rows, so this is not part of `userScope`. It returns sums only. */
export const aiBudget = {
  spentSince,

  /** Reserves the cost, or says which cap is reached. The lock stops parallel requests from passing a cap together. */
  reserve: (db: Db, entry: Reservation, caps: Caps, since: Date): Promise<{ id: string } | { reached: "user" | "app" }> =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${BUDGET_LOCK})`);
      const spent = await spentSince(tx, entry.userId, since);
      if (spent.userMicros + entry.costMicros > caps.userMicros) return { reached: "user" };
      if (spent.appMicros + entry.costMicros > caps.appMicros) return { reached: "app" };
      const [row] = await tx.insert(aiUsage).values({ ...entry, status: "reserved" }).returning({ id: aiUsage.id });
      return { id: row!.id };
    }),

  settle: async (
    db: Db,
    userId: string,
    id: string,
    result: Partial<Pick<typeof aiUsage.$inferInsert, "costMicros" | "inputTokens" | "outputTokens">> & { status: "done" | "failed" },
  ) => void (await db.update(aiUsage).set(result).where(and(eq(aiUsage.userId, userId), eq(aiUsage.id, id)))),
};
