import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** System table: one row per background service, with no user content. */
export const workerHeartbeat = pgTable("worker_heartbeat", {
  service: text("service").primaryKey(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
});
