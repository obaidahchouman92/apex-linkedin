import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { type DbHandle, MIGRATIONS_FOLDER } from "./client.ts";
import * as schema from "./schema.ts";

/** PostgreSQL inside Node, for tests and laptop development. Without a folder, data stays in memory. */
export async function openLocalDb(dataDir?: string): Promise<DbHandle> {
  const client = new PGlite(dataDir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return { db, close: () => client.close() };
}
