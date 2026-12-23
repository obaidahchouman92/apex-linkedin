import { and, desc, eq, gt, ne } from "drizzle-orm";
import type { Db } from "./client.ts";
import { auditEvent, session } from "./schema.ts";

/**
 * The only way application code reads or changes user-owned data.
 * Every query below includes the user ID, which must come from the verified session.
 */
export function userScope(db: Db, userId: string) {
  if (!userId) throw new Error("A user ID is required");

  return {
    userId,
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
export type UserScope = ReturnType<typeof userScope>;
