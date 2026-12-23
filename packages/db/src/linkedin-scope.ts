import { and, eq, gt, lte, or } from "drizzle-orm";
import type { Db } from "./client.ts";
import { linkedinConnection, oauthState } from "./schema.ts";

export type LinkedInConnection = typeof linkedinConnection.$inferSelect;
type NewConnection = Omit<LinkedInConnection, "id" | "userId" | "invalid" | "connectedAt">;

/** The LinkedIn connection of one user. Part of `userScope`. */
export function linkedInScope(db: Db, userId: string) {
  const own = eq(linkedinConnection.userId, userId);
  return {
    /** Without the token. */
    get: async () => {
      const [row] = await db
        .select({
          memberId: linkedinConnection.memberId,
          memberName: linkedinConnection.memberName,
          expiresAt: linkedinConnection.expiresAt,
          invalid: linkedinConnection.invalid,
        })
        .from(linkedinConnection)
        .where(own);
      return row ?? null;
    },
    /** With the encrypted token. Only for publishing. */
    getSealed: async (): Promise<LinkedInConnection | null> => (await db.select().from(linkedinConnection).where(own))[0] ?? null,
    /** Replaces an earlier connection. */
    save: async (values: NewConnection) => {
      await db.delete(linkedinConnection).where(own);
      await db.insert(linkedinConnection).values({ ...values, userId });
    },
    markInvalid: async (connectionId: string) =>
      void (await db.update(linkedinConnection).set({ invalid: true }).where(and(own, eq(linkedinConnection.id, connectionId)))),
    remove: async () => (await db.delete(linkedinConnection).where(own).returning({ id: linkedinConnection.id })).length > 0,

    /** Starts a sign-in. Older ones of this session, and expired ones, stop working. */
    addState: async (values: { stateHash: string; sessionId: string; expiresAt: Date }) => {
      const old = or(eq(oauthState.sessionId, values.sessionId), lte(oauthState.expiresAt, new Date()));
      await db.delete(oauthState).where(and(eq(oauthState.userId, userId), old));
      await db.insert(oauthState).values({ ...values, userId });
    },
    /** True only once: the row is deleted in the same step that checks it. */
    takeState: async (stateHash: string, sessionId: string, now = new Date()) => {
      const rows = await db
        .delete(oauthState)
        .where(
          and(
            eq(oauthState.userId, userId),
            eq(oauthState.sessionId, sessionId),
            eq(oauthState.stateHash, stateHash),
            gt(oauthState.expiresAt, now),
          ),
        )
        .returning({ stateHash: oauthState.stateHash });
      return rows.length > 0;
    },
  };
}
