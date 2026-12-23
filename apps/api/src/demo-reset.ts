import { createLogger, demoSchema, loadConfig } from "@apex/config";
import { connect } from "@apex/db";
import { bucketStorage } from "@apex/integrations";
import { resetDemo } from "./demo.ts";

// Runs inside Railway, so the database never needs a public address. See docs/DEPLOYMENT.md.
const logger = createLogger("demo-reset");
try {
  const config = loadConfig(demoSchema, process.env);
  const { db, close } = connect(config.DATABASE_URL, (err) => logger.error({ err }, "database connection lost"));
  const storage = bucketStorage({
    endpoint: config.BUCKET_ENDPOINT,
    region: config.BUCKET_REGION,
    bucket: config.BUCKET_NAME,
    accessKeyId: config.BUCKET_ACCESS_KEY_ID,
    secretAccessKey: config.BUCKET_SECRET_ACCESS_KEY,
  });
  try {
    await resetDemo({ db, storage, password: config.DEMO_PASSWORD, log: logger });
    logger.info("demo account is ready");
  } finally {
    await close();
  }
} catch (err) {
  logger.error({ err }, "demo reset failed");
  process.exitCode = 1;
}
