import type { Logger } from "@apex/config";
import { type PublishDeps, publishDuePost } from "@apex/core";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";

const QUEUE = "publish";

/** Redis only carries post IDs. The database decides whether a post may be sent. */
export function startPublishQueue(redisUrl: string, deps: PublishDeps, logger: Logger, queueName = QUEUE) {
  // family 0 allows both IPv4 and IPv6 on Railway's private network.
  const producer = new Redis(redisUrl, { family: 0, maxRetriesPerRequest: 1 });
  // BullMQ requires null here, because a worker waits for jobs for a long time.
  const consumer = new Redis(redisUrl, { family: 0, maxRetriesPerRequest: null });
  const onError = (err: Error) => logger.error({ err }, "redis connection error");
  producer.on("error", onError);
  consumer.on("error", onError);

  const queue = new Queue<{ postId: string }>(queueName, { connection: producer });
  const worker = new Worker<{ postId: string }>(
    queueName,
    async (job) => {
      const outcome = await publishDuePost(deps, job.data.postId);
      if (outcome !== "skipped") logger.info({ postId: job.data.postId, outcome }, "publication finished");
    },
    { connection: consumer, concurrency: 5 },
  );
  queue.on("error", onError);
  worker.on("error", onError);
  worker.on("failed", (job, err) => logger.error({ err, postId: job?.data.postId }, "publication job failed"));

  return {
    enqueue: async (postId: string) => {
      // The same ID is not queued twice. Finished jobs are removed, so a later retry can use it again.
      await queue.add("publish", { postId }, { jobId: postId, removeOnComplete: true, removeOnFail: true });
    },
    /** Waits for posts that are being sent right now. */
    close: async () => {
      await worker.close();
      await queue.close();
      producer.disconnect();
      consumer.disconnect();
    },
  };
}
