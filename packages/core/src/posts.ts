import type { Post, UserScope } from "@apex/db";
import type { PostStatus } from "@apex/shared";
import { contentHash } from "./content-hash.ts";
import { RuleError } from "./rule-error.ts";
import { toInstant } from "./time.ts";

const MAX_DAYS_AHEAD = 365;

export function postHash(post: Post): string {
  return contentHash({ body: post.body, media: [], provider: post.provider, targetAccount: post.targetAccount });
}

/** Locks the post, checks that the action is allowed now, then runs it. All in one transaction. */
function change<T>(
  scope: UserScope,
  id: string,
  allowed: PostStatus[],
  refusal: string,
  work: (tx: UserScope, post: Post) => Promise<T>,
): Promise<T> {
  return scope.transaction(async (tx) => {
    const post = await tx.posts.lock(id);
    if (!post) throw new RuleError("not_found", "This post does not exist.");
    if (!allowed.includes(post.status)) throw new RuleError("conflict", refusal);
    if ((await tx.publications.latest(id))?.state === "sending") {
      throw new RuleError("conflict", "This post is being published right now. Try again in a minute.");
    }
    return work(tx, post);
  });
}

/** Cancels the approval, and with it any planned retry of the old content. */
async function revokeApproval(tx: UserScope, id: string) {
  await tx.approvals.revoke("post", id);
  await tx.publications.cancelPending(id);
}

async function refuseUnresolved(tx: UserScope, id: string) {
  if ((await tx.publications.latest(id))?.state === "unknown") {
    throw new RuleError("conflict", "This post may already be on LinkedIn. Check there first, and tell us what you found.");
  }
}

function sameRevision(post: Post, revision: number) {
  if (post.revision !== revision) {
    throw new RuleError("conflict", "This post changed since you opened it. Reload the page to see the latest version.");
  }
}

function futureTime(localTime: string, timeZone: string, now: Date): Date {
  const time = toInstant(localTime, timeZone);
  if (time <= now) throw new RuleError("invalid", "Choose a time in the future.");
  if (time.getTime() - now.getTime() > MAX_DAYS_AHEAD * 86_400_000) {
    throw new RuleError("invalid", "Choose a time within the next year.");
  }
  return time;
}

export function createPost(scope: UserScope, body: string, origin: "manual" | "ai" = "manual"): Promise<Post> {
  return scope.transaction(async (tx) => {
    // AI content always starts by waiting for a human decision.
    const post = await tx.posts.create({ body, origin, status: origin === "ai" ? "pending_approval" : "draft" });
    await tx.posts.addVersion(post.id, body, origin);
    return post;
  });
}

/** Any change to the text cancels the approval. A scheduled post must then be approved again. */
export function editPost(scope: UserScope, id: string, input: { body: string; revision: number }): Promise<Post> {
  const refusal = "A published post cannot be edited.";
  return change(scope, id, ["draft", "pending_approval", "scheduled", "failed"], refusal, async (tx, post) => {
    sameRevision(post, input.revision);
    if (post.body === input.body) return post;
    await refuseUnresolved(tx, id);
    await revokeApproval(tx, id);
    await tx.posts.addVersion(id, input.body, "manual");
    const status = post.status === "scheduled" ? "pending_approval" : post.status === "failed" ? "draft" : post.status;
    return (await tx.posts.update(id, { body: input.body, status, scheduledAt: null }))!;
  });
}

export function submitPost(scope: UserScope, id: string, revision: number): Promise<Post> {
  return change(scope, id, ["draft"], "Only a draft can be sent for approval.", async (tx, post) => {
    sameRevision(post, revision);
    return (await tx.posts.update(id, { status: "pending_approval", rejectionReason: null }))!;
  });
}

/** Records that the user approved exactly the content they saw, and schedules it. */
export function approvePost(
  scope: UserScope,
  id: string,
  input: { contentHash: string; localTime: string | null },
  now = new Date(),
): Promise<Post> {
  const refusal = "Only a post that waits for approval can be approved.";
  return change(scope, id, ["pending_approval"], refusal, async (tx, post) => {
    const hash = postHash(post);
    if (hash !== input.contentHash) {
      throw new RuleError("conflict", "This post changed since you opened it. Review the latest version, then approve it.");
    }
    const scheduledAt = input.localTime ? futureTime(input.localTime, await tx.account.timeZone(), now) : now;
    await revokeApproval(tx, id);
    await tx.approvals.grant("post", id, hash);
    await tx.audit.record("post_approved");
    return (await tx.posts.update(id, { status: "scheduled", scheduledAt, rejectionReason: null }))!;
  });
}

export function rejectPost(scope: UserScope, id: string, reason: string): Promise<Post> {
  const refusal = "Only a post that waits for approval can be rejected.";
  return change(scope, id, ["pending_approval"], refusal, async (tx) => {
    await tx.audit.record("post_rejected");
    return (await tx.posts.update(id, { status: "draft", rejectionReason: reason || "No reason given." }))!;
  });
}

/** A new time does not change the content, so the approval stays valid. */
export function reschedulePost(scope: UserScope, id: string, localTime: string, now = new Date()): Promise<Post> {
  return change(scope, id, ["scheduled"], "Only a scheduled post can be moved.", async (tx) => {
    const scheduledAt = futureTime(localTime, await tx.account.timeZone(), now);
    return (await tx.posts.update(id, { scheduledAt }))!;
  });
}

export function unschedulePost(scope: UserScope, id: string): Promise<Post> {
  return change(scope, id, ["scheduled"], "This post is not scheduled.", async (tx) => {
    await revokeApproval(tx, id);
    return (await tx.posts.update(id, { status: "draft", scheduledAt: null }))!;
  });
}

export function deletePost(scope: UserScope, id: string): Promise<void> {
  const refusal = "A published post stays in your history.";
  return change(scope, id, ["draft", "pending_approval", "scheduled", "failed"], refusal, async (tx) => {
    await revokeApproval(tx, id);
    await tx.posts.remove(id);
  });
}

/** Tries a failed post again with the same approved content. */
export function retryPost(scope: UserScope, id: string, now = new Date()): Promise<Post> {
  return change(scope, id, ["failed"], "Only a failed post can be tried again.", async (tx, post) => {
    await refuseUnresolved(tx, id);
    const approval = await tx.approvals.active("post", id);
    const publication = approval && (await tx.publications.byApproval(approval.id));
    if (!publication || approval.contentHash !== postHash(post)) {
      throw new RuleError("conflict", "This post needs a new approval first.");
    }
    await tx.publications.update(publication.id, { state: "pending", tries: 0, nextAttemptAt: now });
    await tx.audit.record("post_retry_requested");
    return (await tx.posts.update(id, { status: "scheduled", scheduledAt: now }))!;
  });
}

/** After an unknown outcome, only the user can say whether the post is on LinkedIn. */
export function resolveUnknown(scope: UserScope, id: string, onLinkedIn: boolean, now = new Date()): Promise<Post> {
  return change(scope, id, ["failed"], "There is nothing to check for this post.", async (tx) => {
    const publication = await tx.publications.latest(id);
    if (publication?.state !== "unknown") throw new RuleError("conflict", "There is nothing to check for this post.");
    await tx.publications.update(
      publication.id,
      onLinkedIn
        ? { state: "published", errorCode: null, publishedAt: now, checkedByUserAt: now }
        : { state: "failed", errorCode: "not_on_linkedin", checkedByUserAt: now },
    );
    await tx.audit.record(onLinkedIn ? "post_confirmed_on_linkedin" : "post_confirmed_not_on_linkedin");
    return (await tx.posts.update(id, { status: onLinkedIn ? "published" : "failed" }))!;
  });
}
