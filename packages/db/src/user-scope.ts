import { and, desc, eq, gt, ne, notExists } from "drizzle-orm";
import type { Db } from "./client.ts";
import { analyticsScope } from "./analytics-scope.ts";
import { assistantScope } from "./assistant-scope.ts";
import { contentScope } from "./content-scope.ts";
import { engagementScope } from "./engagement-scope.ts";
import { linkedInScope } from "./linkedin-scope.ts";
import { auditEvent, session, user } from "./schema.ts";

const TIME_ZONE_CHOSEN = "time_zone_chosen";

/**
 * The only way application code reads or changes user-owned data.
 * Every query below includes the user ID, which must come from the verified session.
 */
export function userScope(db: Db, userId: string): UserScope {
  return {
    ...createScope(db, userId),
    transaction: (work) => db.transaction((tx) => work(userScope(tx, userId))),
  };
}

function createScope(db: Db, userId: string) {
  if (!userId) throw new Error("A user ID is required");

  return {
    userId,
    ...contentScope(db, userId),
    linkedIn: linkedInScope(db, userId),
    engagement: engagementScope(db, userId),
    analytics: analyticsScope(db, userId),
    assistant: assistantScope(db, userId),

    account: {
      timeZone: async () => {
        const [row] = await db.select({ timeZone: user.timeZone }).from(user).where(eq(user.id, userId));
        return row?.timeZone ?? "UTC";
      },
      setTimeZone: async (timeZone: string) => {
        await db.update(user).set({ timeZone, updatedAt: new Date() }).where(eq(user.id, userId));
        await db.insert(auditEvent).values({ userId, action: TIME_ZONE_CHOSEN });
      },
      /** Replaces only the initial UTC, never a choice. Not for the demo account, because its visitors share one clock. */
      setDeviceTimeZone: async (timeZone: string) => {
        const chosen = db
          .select({ id: auditEvent.id })
          .from(auditEvent)
          .where(and(eq(auditEvent.userId, userId), eq(auditEvent.action, TIME_ZONE_CHOSEN)));
        const changed = await db
          .update(user)
          .set({ timeZone, updatedAt: new Date() })
          .where(and(eq(user.id, userId), eq(user.timeZone, "UTC"), eq(user.isDemo, false), ne(user.timeZone, timeZone), notExists(chosen)))
          .returning({ id: user.id });
        return changed.length > 0;
      },
    },
    sessions: {
      /** Never returns the session token. */
      list: () =>
        db
          .select({
            id: session.id,
            createdAt: session.createdAt,
            expiresAt: session.expiresAt,
            ipAddress: session.ipAddress,
            userAgent: session.userAgent,
          })
          .from(session)
          .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
          .orderBy(desc(session.createdAt)),

      /** Returns false when the session does not exist or belongs to someone else. */
      revoke: async (id: string) => {
        const rows = await db
          .delete(session)
          .where(and(eq(session.userId, userId), eq(session.id, id)))
          .returning({ id: session.id });
        return rows.length > 0;
      },

      revokeOthers: async (currentId: string) => {
        const rows = await db
          .delete(session)
          .where(and(eq(session.userId, userId), ne(session.id, currentId)))
          .returning({ id: session.id });
        return rows.length;
      },
    },
    audit: {
      record: async (action: string) => void (await db.insert(auditEvent).values({ userId, action })),
      list: (limit = 20) =>
        db
          .select({ action: auditEvent.action, createdAt: auditEvent.createdAt })
          .from(auditEvent)
          .where(eq(auditEvent.userId, userId))
          .orderBy(desc(auditEvent.createdAt))
          .limit(limit),
    },
  };
}

export type UserScope = ReturnType<typeof createScope> & {
  /** Runs several steps as one. If any step fails, none of them is saved. */
  transaction: <T>(work: (scope: UserScope) => Promise<T>) => Promise<T>;
};
