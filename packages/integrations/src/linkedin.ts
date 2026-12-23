import type { PublishErrorCode } from "@apex/shared";

export type PublishInput = {
  /** Our own reference for this publication. */
  publicationId: string;
  body: string;
  targetAccount: string;
  signal: AbortSignal;
};

export type PublishResult =
  | { kind: "published"; externalId: string }
  /** The post was certainly not created, and trying again later is safe. */
  | { kind: "retry"; code: PublishErrorCode; retryAfterMs?: number }
  /** The post was certainly not created, and trying again would fail the same way. */
  | { kind: "rejected"; code: PublishErrorCode }
  /** The request was sent but we do not know what happened. Must never be retried automatically. */
  | { kind: "unknown"; code: PublishErrorCode };

/** An error thrown by `publish` counts as an unknown outcome. */
export interface LinkedInPublisher {
  publish(input: PublishInput): Promise<PublishResult>;
}
