import type { Logger } from "@apex/config";
import { type AlertDeps, checkWorker } from "@apex/core";

/** Checks every minute that the worker is alive, and emails if it is not. */
export function startWorkerMonitor(deps: AlertDeps, logger: Logger, intervalMs = 60_000): () => void {
  const startedAt = new Date();
  const timer = setInterval(() => {
    checkWorker(deps, startedAt).catch((err: unknown) => logger.error({ err }, "worker check failed"));
  }, intervalMs);
  return () => clearInterval(timer);
}
