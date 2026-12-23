import type { MediaKind, PublishErrorCode } from "@apex/shared";
import type { SealedToken } from "./token-box.ts";

export type PublishMedia = { kind: MediaKind; mimeType: string; sha256: string; storageKey: string; altText: string };
export type PublishConnection = {
  memberId: string;
  expiresAt: Date;
  /** LinkedIn refused this token before. */
  invalid: boolean;
  /** Only the official publisher can open it. */
  token: SealedToken;
};

export type PublishInput = {
  /** Our own reference for this publication. */
  publicationId: string;
  /** The verified owner of the post. */
  userId: string;
  body: string;
  targetAccount: string;
  media: PublishMedia | null;
  connection: PublishConnection | null;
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

/** How we name a LinkedIn member. It is part of what the user approves. */
export const memberUrn = (memberId: string) => `urn:li:person:${memberId}`;
