import type { Logger } from "@apex/config";
import { type Db, recordHeartbeat } from "@apex/db";

export const WORKER_SERVICE = "worker";
export const HEARTBEAT_MS = 30_000;

/** Records that the worker is alive. Returns a function that stops it. */
export function startHeartbeat(db: Db, logger: Logger, intervalMs = HEARTBEAT_MS): () => void {
  const beat = () =>
    recordHeartbeat(db, WORKER_SERVICE).catch((err: unknown) => logger.error({ err }, "heartbeat failed"));
  void beat();
  const timer = setInterval(() => void beat(), intervalMs);
  return () => clearInterval(timer);
}
