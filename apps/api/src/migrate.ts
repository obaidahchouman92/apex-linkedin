import { createLogger, loadConfig, migrateSchema } from "@apex/config";
import { runMigrations } from "@apex/db";

// Railway runs this inside its private network before each API deployment.
const logger = createLogger("migrate");
try {
  await runMigrations(loadConfig(migrateSchema, process.env).DATABASE_URL);
  logger.info("migrations applied");
} catch (err) {
  logger.error({ err }, "migration failed");
  process.exitCode = 1;
}
