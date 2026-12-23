import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { conversation, message } from "./schema.ts";

/** The assistant conversations of one user. Part of `userScope`. */
export function assistantScope(db: Db, userId: string) {
  const own = (id: string) => and(eq(conversation.userId, userId), eq(conversation.id, id));
  const columns = { id: message.id, role: message.role, content: message.content, sources: message.sources, createdAt: message.createdAt };
  const inConversation = (id: string) => and(eq(message.userId, userId), eq(message.conversationId, id));

  return {
    conversations: () =>
      db
        .select({ id: conversation.id, title: conversation.title, updatedAt: conversation.updatedAt })
        .from(conversation)
        .where(eq(conversation.userId, userId))
        .orderBy(desc(conversation.updatedAt))
        .limit(50),
    exists: async (id: string) => (await db.select({ id: conversation.id }).from(conversation).where(own(id))).length > 0,
    messages: (id: string) => db.select(columns).from(message).where(inConversation(id)).orderBy(asc(message.createdAt)).limit(200),
    /** The newest messages, oldest first. */
    recent: async (id: string, limit: number) =>
      (await db.select(columns).from(message).where(inConversation(id)).orderBy(desc(message.createdAt)).limit(limit)).reverse(),
    create: async (title: string) => (await db.insert(conversation).values({ userId, title }).returning({ id: conversation.id }))[0]!.id,
    add: async (conversationId: string, values: { role: "user" | "assistant"; content: string; sources: string[] }) => {
      // The exact clock time, so a question and its answer keep their order.
      const [row] = await db
        .insert(message)
        .values({ ...values, userId, conversationId, createdAt: sql`clock_timestamp()` })
        .returning(columns);
      await db.update(conversation).set({ updatedAt: new Date() }).where(own(conversationId));
      return row!;
    },
    remove: async (id: string) => (await db.delete(conversation).where(own(id)).returning({ id: conversation.id })).length > 0,
  };
}
