import type { LinkedInPublisher, PublishInput, PublishResult } from "@apex/integrations";
import { type Db, system, type UserScope, userScope } from "@apex/db";
import type { PostProvider } from "@apex/shared";
import { mayPublishForReal, type RealPublishing } from "./linkedin.ts";
import { postHash } from "./posts.ts";

export const MAX_TRIES = 5;
/** Covers reading and uploading a file, and then the post itself. */
export const CALL_TIMEOUT_MS = 150_000;
/** Much longer than one call can take, so a slow worker is never mistaken for a crashed one. */
export const INTERRUPTED_AFTER_MS = 5 * 60_000;

export type PublishDeps = {
  db: Db;
  /** Real publishing is impossible unless an official publisher is given here. */
  publishers: Partial<Record<PostProvider, LinkedInPublisher>>;
  /** Who may publish for real. Nobody, unless this is given. */
  realPublishing?: RealPublishing;
  now?: () => Date;
};
export type PublishOutcome = PublishResult["kind"] | "skipped" | "approval_missing";

type Claim = { provider: PostProvider; attempt: number; connectionId: string | null; input: Omit<PublishInput, "signal"> };

/** Sends one post if it is due and approved. Safe to call many times, from many workers. */
export async function publishDuePost(deps: PublishDeps, postId: string): Promise<PublishOutcome> {
  const now = deps.now ?? (() => new Date());
  const owner = await system.postOwner(deps.db, postId);
  if (!owner) return "skipped";
  const scope = userScope(deps.db, owner.userId);

  // The database refuses such a post too. This covers an account that became a demo account later.
  if (owner.isDemo && owner.provider !== "mock") {
    return scope.transaction((tx) => refuseDemoPost(tx, postId, now()));
  }

  // Step 1: claim the post and save an attempt. This is stored before anything is sent.
  const claim = await scope.transaction((tx) => claimPost(tx, postId, now()));
  if (typeof claim === "string") return claim;

  // Step 2: send. Real publishing needs the server's switch and list, checked again at this moment.
  const { provider } = claim;
  const allowed = provider === "mock" || mayPublishForReal(deps.realPublishing, owner);
  const publisher = allowed ? deps.publishers[provider] : undefined;
  const result: PublishResult = publisher
    ? await send(publisher, claim.input)
    : { kind: "rejected", code: "official_disabled" };

  // Step 3: save what happened. If we crash before this, step 1 leaves the post marked as "sending".
  await scope.transaction(async (tx) => {
    await saveResult(tx, postId, claim.input.publicationId, claim.attempt, result, now());
    // Only the connection we used. The user may have connected again in the meantime.
    const expired = result.kind === "rejected" && result.code === "connection_expired";
    if (expired && claim.connectionId) await tx.linkedIn.markInvalid(claim.connectionId);
  });
  return result.kind;
}

async function refuseDemoPost(tx: UserScope, postId: string, now: Date): Promise<PublishOutcome> {
  const post = await tx.posts.lock(postId);
  if (post?.status !== "scheduled" || !post.scheduledAt || post.scheduledAt > now) return "skipped";
  await tx.approvals.revoke("post", postId);
  await tx.publications.cancelPending(postId);
  await tx.posts.update(postId, { status: "failed" });
  return "rejected";
}

async function claimPost(tx: UserScope, postId: string, now: Date): Promise<Claim | "skipped" | "approval_missing"> {
  // The lock makes a second worker wait here. It then sees "sending" and stops.
  const post = await tx.posts.lock(postId);
  if (post?.status !== "scheduled" || !post.scheduledAt || post.scheduledAt > now) return "skipped";

  const approval = await tx.approvals.active("post", postId);
  const contentHash = postHash(post);
  if (approval?.contentHash !== contentHash) {
    // Never send content that nobody approved. Ask the user again.
    await tx.approvals.revoke("post", postId);
    await tx.publications.cancelPending(postId);
    await tx.posts.update(postId, { status: "pending_approval", scheduledAt: null });
    return "approval_missing";
  }

  const { provider, targetAccount } = post;
  const publication =
    (await tx.publications.byApproval(approval.id)) ??
    (await tx.publications.create({ postId, approvalId: approval.id, contentHash, provider, targetAccount, state: "pending" }));
  if (publication.state !== "pending") return "skipped";
  if (publication.nextAttemptAt && publication.nextAttemptAt > now) return "skipped";

  const attempt = publication.attemptCount + 1;
  await tx.publications.startAttempt(publication.id, attempt);
  await tx.publications.update(publication.id, {
    state: "sending",
    sendingSince: now,
    nextAttemptAt: null,
    attemptCount: attempt,
    tries: publication.tries + 1,
  });
  const { media, userId, body } = post;
  const stored = provider === "official" ? await tx.linkedIn.getSealed() : null;
  const connection = stored && {
    memberId: stored.memberId,
    expiresAt: stored.expiresAt,
    invalid: stored.invalid,
    token: { ciphertext: stored.tokenCiphertext, nonce: stored.tokenNonce, keyVersion: stored.tokenKeyVersion },
  };
  return {
    attempt,
    provider,
    connectionId: stored?.id ?? null,
    input: { publicationId: publication.id, userId, body, targetAccount, media, connection },
  };
}

async function send(publisher: LinkedInPublisher, input: Claim["input"]): Promise<PublishResult> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<PublishResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ kind: "unknown", code: "timeout" });
    }, CALL_TIMEOUT_MS);
  });
  try {
    return await Promise.race([publisher.publish({ ...input, signal: controller.signal }), timeout]);
  } catch {
    // The request may have arrived before the error, so we cannot say that nothing was posted.
    return { kind: "unknown", code: "interrupted" };
  } finally {
    clearTimeout(timer);
  }
}

async function saveResult(
  tx: UserScope,
  postId: string,
  publicationId: string,
  attempt: number,
  result: PublishResult,
  now: Date,
) {
  await tx.posts.lock(postId);
  const publication = await tx.publications.get(publicationId);
  // "unknown" is allowed too: a very late answer is better than no answer.
  if (!publication || publication.attemptCount !== attempt) return;
  if (publication.state !== "sending" && publication.state !== "unknown") return;

  const errorCode = result.kind === "published" ? null : result.code;
  await tx.publications.finishAttempt(publicationId, attempt, { outcome: result.kind, errorCode });

  if (result.kind === "published") {
    const { externalId } = result;
    await tx.publications.update(publicationId, { state: "published", externalId, errorCode, publishedAt: now });
    await tx.posts.update(postId, { status: "published" });
    return;
  }
  if (result.kind === "retry" && publication.tries < MAX_TRIES) {
    const nextAttemptAt = new Date(now.getTime() + retryDelayMs(publication.tries, result.retryAfterMs));
    await tx.publications.update(publicationId, { state: "pending", errorCode, nextAttemptAt });
    return;
  }
  const unknown = result.kind === "unknown";
  await tx.publications.update(publicationId, { state: unknown ? "unknown" : "failed", errorCode });
  await tx.posts.update(postId, { status: "failed" });
  await tx.publications.raiseAlert(unknown ? "publication_unknown" : "publication_failed", publicationId);
}

/** Waits 1, 2, 4, 8 minutes, plus up to 20% at random. Never less than LinkedIn asked for. */
export function retryDelayMs(tries: number, retryAfterMs = 0, random = Math.random): number {
  const backoff = 60_000 * 2 ** (tries - 1);
  return Math.round(Math.max(backoff, retryAfterMs) * (1 + 0.2 * random()));
}

/** Finds posts that a crashed worker left behind. They may be on LinkedIn, so they are never sent again automatically. */
export async function recoverInterrupted({ db, now = () => new Date() }: Pick<PublishDeps, "db" | "now">): Promise<number> {
  const cutoff = new Date(now().getTime() - INTERRUPTED_AFTER_MS);
  const postIds = await system.interruptedPostIds(db, cutoff);
  for (const postId of postIds) {
    const owner = await system.postOwner(db, postId);
    if (!owner) continue;
    await userScope(db, owner.userId).transaction(async (tx) => {
      await tx.posts.lock(postId);
      const publication = await tx.publications.latest(postId);
      if (publication?.state !== "sending" || !publication.sendingSince || publication.sendingSince >= cutoff) return;
      await saveResult(tx, postId, publication.id, publication.attemptCount, { kind: "unknown", code: "interrupted" }, now());
    });
  }
  return postIds.length;
}
