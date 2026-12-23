import type { Logger } from "@apex/config";
import { type Db, recordHeartbeat, WORKER_SERVICE } from "@apex/db";

export { WORKER_SERVICE };
export const HEARTBEAT_MS = 30_000;

/**
 * Does the regular work, then records that the worker is alive. If the work fails, no heartbeat
 * is written, so the alert also covers a worker that runs but cannot do its job.
 */
export function startHeartbeat(
  db: Db,
  logger: Logger,
  intervalMs = HEARTBEAT_MS,
  work: () => Promise<void> = async () => {},
): () => Promise<void> {
  let running: Promise<void> | null = null;
  const beat = () => {
    // A slow round is never started twice.
    running ??= work()
      .then(() => recordHeartbeat(db, WORKER_SERVICE))
      .catch((err: unknown) => logger.error({ err }, "worker round failed"))
      .finally(() => {
        running = null;
      });
  };
  beat();
  const timer = setInterval(beat, intervalMs);
  return async () => {
    clearInterval(timer);
    await running;
  };
}
