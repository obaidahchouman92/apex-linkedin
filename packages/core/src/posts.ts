import type { Media, Post, UserScope } from "@apex/db";
import type { PostProvider, PostStatus } from "@apex/shared";
import { contentHash } from "./content-hash.ts";
import { checkConnection, connectedTarget } from "./linkedin.ts";
import { RuleError } from "./rule-error.ts";
import { toInstant } from "./time.ts";

const MAX_DAYS_AHEAD = 365;

export function postHash(post: Post): string {
  const media = post.media ? [`${post.media.kind}:${post.media.sha256}:${post.media.altText}`] : [];
  return contentHash({ body: post.body, media, provider: post.provider, targetAccount: post.targetAccount });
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

/** Other AI variations are kept as versions, so the user can pick one in the editor. */
export function createPost(
  scope: UserScope,
  body: string,
  origin: "manual" | "ai" = "manual",
  otherVersions: string[] = [],
): Promise<Post> {
  return scope.transaction(async (tx) => {
    // AI content always starts by waiting for a human decision.
    const post = await tx.posts.create({ body, origin, status: origin === "ai" ? "pending_approval" : "draft" });
    for (const version of otherVersions) await tx.posts.addVersion(post.id, version, origin);
    await tx.posts.addVersion(post.id, body, origin);
    return post;
  });
}

const EDITABLE: PostStatus[] = ["draft", "pending_approval", "scheduled", "failed"];
const NOT_EDITABLE = "A published post cannot be edited.";

/** Changed AI content always waits for a human decision. */
function statusAfterEdit(status: PostStatus, origin: "manual" | "ai"): PostStatus {
  if (origin === "ai" || status === "scheduled") return "pending_approval";
  return status === "failed" ? "draft" : status;
}

/** Any change to the text cancels the approval. A scheduled post must then be approved again. */
export function editPost(
  scope: UserScope,
  id: string,
  input: { body: string; revision: number },
  origin: "manual" | "ai" = "manual",
): Promise<Post> {
  return change(scope, id, EDITABLE, NOT_EDITABLE, async (tx, post) => {
    sameRevision(post, input.revision);
    if (post.body === input.body) return post;
    await refuseUnresolved(tx, id);
    await revokeApproval(tx, id);
    await tx.posts.addVersion(id, input.body, origin);
    const status = statusAfterEdit(post.status, origin);
    const ai = origin === "ai" ? { origin } : {};
    return (await tx.posts.update(id, { body: input.body, status, scheduledAt: null, ...ai }))!;
  });
}

/** Answers early, so we do not pay for an AI result that could not be saved. The save checks everything again. */
export async function editablePost(scope: UserScope, id: string, revision: number): Promise<Post> {
  return change(scope, id, EDITABLE, NOT_EDITABLE, async (tx, post) => {
    sameRevision(post, revision);
    await refuseUnresolved(tx, id);
    return post;
  });
}

/** Adds, replaces or removes the attached file. This cancels the approval, exactly like a text change. */
export function setPostMedia(
  scope: UserScope,
  id: string,
  revision: number,
  media: Omit<Media, "id" | "userId" | "createdAt"> | null,
): Promise<{ post: Post; removed: Media | null }> {
  return change(scope, id, EDITABLE, NOT_EDITABLE, async (tx, post) => {
    sameRevision(post, revision);
    await refuseUnresolved(tx, id);
    await revokeApproval(tx, id);
    if (post.media) await tx.media.remove(post.media.id);
    if (media) await tx.media.attach(id, media);
    const status = statusAfterEdit(post.status, media?.origin === "ai" ? "ai" : "manual");
    return { post: (await tx.posts.update(id, { status, scheduledAt: null }))!, removed: post.media };
  });
}

/** Changes only what the image says to people who cannot see it. It is part of what was approved, so this cancels the approval. */
export function setImageDescription(scope: UserScope, id: string, revision: number, altText: string): Promise<Post> {
  return change(scope, id, EDITABLE, NOT_EDITABLE, async (tx, post) => {
    sameRevision(post, revision);
    if (post.media?.kind !== "image") throw new RuleError("conflict", "This post has no image to describe.");
    if (post.media.altText === altText) return post;
    await refuseUnresolved(tx, id);
    await revokeApproval(tx, id);
    // A media record never changes. A new one takes its place and keeps the same stored file.
    const { kind, origin, mimeType, sizeBytes, sha256, storageKey, pages, spec } = post.media;
    await tx.media.remove(post.media.id);
    await tx.media.attach(id, { kind, origin, mimeType, sizeBytes, sha256, storageKey, pages, spec, altText });
    return (await tx.posts.update(id, { status: statusAfterEdit(post.status, "manual"), scheduledAt: null }))!;
  });
}

/** Chooses between the practice mode and the user's own LinkedIn account. This cancels the approval. */
export function setPostTarget(scope: UserScope, id: string, revision: number, provider: PostProvider, now = new Date()): Promise<Post> {
  return change(scope, id, EDITABLE, NOT_EDITABLE, async (tx, post) => {
    sameRevision(post, revision);
    await refuseUnresolved(tx, id);
    const targetAccount = provider === "official" ? await connectedTarget(tx, now) : "mock";
    if (post.provider === provider && post.targetAccount === targetAccount) return post;
    await revokeApproval(tx, id);
    const status = statusAfterEdit(post.status, "manual");
    return (await tx.posts.update(id, { provider, targetAccount, status, scheduledAt: null }))!;
  });
}

/** Deletes the stored token. Posts that were going to LinkedIn go back to practice mode and need a new approval. */
export function disconnectLinkedIn(scope: UserScope): Promise<boolean> {
  return scope.transaction(async (tx) => {
    if (!(await tx.linkedIn.remove())) return false;
    for (const id of await tx.posts.officialIds()) {
      const post = await tx.posts.lock(id);
      // A post that failed or is being sent keeps its history.
      if (!post || !["draft", "pending_approval", "scheduled"].includes(post.status)) continue;
      if ((await tx.publications.latest(id))?.state === "sending") continue;
      await revokeApproval(tx, id);
      const status = statusAfterEdit(post.status, "manual");
      await tx.posts.update(id, { provider: "mock", targetAccount: "mock", status, scheduledAt: null });
    }
    await tx.audit.record("linkedin_disconnected");
    return true;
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
    await checkConnection(tx, post, scheduledAt, now);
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
  return change(scope, id, ["scheduled"], "Only a scheduled post can be moved.", async (tx, post) => {
    const scheduledAt = futureTime(localTime, await tx.account.timeZone(), now);
    await checkConnection(tx, post, scheduledAt, now);
    return (await tx.posts.update(id, { scheduledAt }))!;
  });
}

export function unschedulePost(scope: UserScope, id: string): Promise<Post> {
  return change(scope, id, ["scheduled"], "This post is not scheduled.", async (tx) => {
    await revokeApproval(tx, id);
    return (await tx.posts.update(id, { status: "draft", scheduledAt: null }))!;
  });
}

/** Returns the attached file, so the caller can delete it from storage. */
export function deletePost(scope: UserScope, id: string): Promise<Media | null> {
  return change(scope, id, EDITABLE, "A published post stays in your history.", async (tx, post) => {
    await refuseUnresolved(tx, id);
    await revokeApproval(tx, id);
    if (post.media) await tx.media.remove(post.media.id);
    await tx.posts.remove(id);
    return post.media;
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
    await checkConnection(tx, post, now, now);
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
