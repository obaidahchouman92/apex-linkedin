import { eq, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { workerHeartbeat } from "./schema.ts";

export const WORKER_SERVICE = "worker";

export async function pingDb(db: Db): Promise<void> {
  await db.execute(sql`select 1`);
}

export async function recordHeartbeat(db: Db, service: string, at = new Date()): Promise<void> {
  await db
    .insert(workerHeartbeat)
    .values({ service, lastSeenAt: at })
    .onConflictDoUpdate({ target: workerHeartbeat.service, set: { lastSeenAt: at } });
}

export async function lastHeartbeat(db: Db, service: string): Promise<Date | null> {
  const [row] = await db.select().from(workerHeartbeat).where(eq(workerHeartbeat.service, service));
  return row?.lastSeenAt ?? null;
}
