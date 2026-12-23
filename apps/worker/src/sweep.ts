import type { Logger } from "@apex/config";
import { type AlertDeps, recoverInterrupted, refreshMetrics, sendPublicationAlerts } from "@apex/core";
import { type Db, system } from "@apex/db";
import { mockMetrics } from "@apex/integrations";

const metrics = mockMetrics();

export type SweepDeps = {
  db: Db;
  logger: Logger;
  /** Hands a post to the queue. Sending the same post twice is harmless. */
  enqueue: (postId: string) => Promise<void>;
  alerts: Omit<AlertDeps, "db">;
};

/** One round of regular work. PostgreSQL says what is due, so nothing depends on Redis keeping data. */
export async function sweep({ db, logger, enqueue, alerts }: SweepDeps): Promise<void> {
  const interrupted = await recoverInterrupted({ db });
  if (interrupted > 0) logger.warn({ count: interrupted }, "found interrupted publications");

  for (const postId of await system.duePostIds(db, new Date())) await enqueue(postId);

  // Missing statistics must not look like a stopped worker. They are tried again next round.
  await refreshMetrics({ db, metrics }).catch((err: unknown) => logger.error({ err }, "statistics could not be updated"));

  // An email problem must not look like a stopped worker. Unsent alerts are tried again next round.
  await sendPublicationAlerts({ db, ...alerts }).catch((err: unknown) => logger.error({ err }, "alert email failed"));
}
