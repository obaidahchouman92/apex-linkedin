import type { EngagementDraft, EngagementEntry, EngagementItem, UserScope } from "@apex/db";
import type { EngagementProvider } from "@apex/integrations";
import { contentHash } from "./content-hash.ts";
import { RuleError } from "./rule-error.ts";

/** A fingerprint of the answer and of who receives it. Items never change, so their ID is enough. */
export function replyHash(item: Pick<EngagementItem, "id" | "kind">, draft: Pick<EngagementDraft, "body">): string {
  return contentHash({ body: draft.body, media: [], provider: "mock", targetAccount: `${item.kind}:${item.id}` });
}

/** Locks the item, so two changes to the same answer cannot mix. */
function change<T>(scope: UserScope, itemId: string, work: (tx: UserScope, entry: EngagementEntry) => Promise<T>): Promise<T> {
  return scope.transaction(async (tx) => {
    if (!(await tx.engagement.lock(itemId))) throw new RuleError("not_found", "This item does not exist.");
    const entry = (await tx.engagement.get(itemId))!;
    if (entry.draft?.status === "sent") throw new RuleError("conflict", "This answer was already sent.");
    return work(tx, entry);
  });
}

function sameRevision({ draft }: EngagementEntry, revision: number) {
  if ((draft?.revision ?? 0) !== revision) {
    throw new RuleError("conflict", "This answer changed since you opened it. Reload the page to see the latest version.");
  }
}

/** Loads new activity. Items that we already have stay as they are. Posts that are really on LinkedIn get no sample comments. */
export async function loadEngagement(scope: UserScope, provider: EngagementProvider, now = new Date()): Promise<number> {
  const published = await scope.posts.list({ status: "published", provider: "mock", offset: 0 });
  const items = await provider.fetch(published.rows.map((post) => post.id), now);
  return scope.engagement.add(items.map((item) => ({ ...item, source: provider.source })));
}

/** Adds a post that the user copied from LinkedIn, because we cannot read other people's posts. */
export function addPastedPost(scope: UserScope, input: { authorName: string; content: string }, now = new Date()): Promise<number> {
  const fixed = { kind: "external_post" as const, source: "pasted" as const, postId: null, authorHeadline: "" };
  return scope.engagement.add([{ ...input, ...fixed, externalId: `pasted-${crypto.randomUUID()}`, receivedAt: now }]);
}

/** Answers early, so we do not pay for an AI result that could not be saved. */
export const answerableItem = (scope: UserScope, itemId: string, revision: number): Promise<EngagementEntry> =>
  change(scope, itemId, async (_tx, entry) => {
    sameRevision(entry, revision);
    return entry;
  });

/** Every new text waits for approval, and an earlier approval no longer counts. */
export function saveReply(
  scope: UserScope,
  itemId: string,
  input: { body: string; revision: number },
  origin: "manual" | "ai" = "manual",
): Promise<EngagementEntry> {
  return change(scope, itemId, async (tx, entry) => {
    sameRevision(entry, input.revision);
    if (entry.draft) {
      await tx.approvals.revoke("engagement", entry.draft.id);
      // Text that started with the AI stays marked, even after a manual edit.
      await tx.engagement.updateDraft(entry.draft.id, { body: input.body, ...(origin === "ai" && { origin }) });
    } else {
      await tx.engagement.createDraft(itemId, { body: input.body, origin });
    }
    return (await tx.engagement.get(itemId))!;
  });
}

export function discardReply(scope: UserScope, itemId: string): Promise<EngagementEntry> {
  return change(scope, itemId, async (tx, { draft }) => {
    if (!draft) throw new RuleError("conflict", "There is no answer to discard.");
    await tx.approvals.revoke("engagement", draft.id);
    await tx.engagement.removeDraft(draft.id);
    await tx.audit.record("reply_rejected");
    return (await tx.engagement.get(itemId))!;
  });
}

/** Records that the user approved exactly the text they saw. */
export function approveReply(scope: UserScope, itemId: string, hash: string): Promise<EngagementEntry> {
  return change(scope, itemId, async (tx, entry) => {
    const { item, draft } = entry;
    if (!draft) throw new RuleError("conflict", "Write an answer first.");
    if (replyHash(item, draft) !== hash) {
      throw new RuleError("conflict", "This answer changed since you opened it. Review the latest version, then approve it.");
    }
    await tx.approvals.revoke("engagement", draft.id);
    await tx.approvals.grant("engagement", draft.id, hash);
    await tx.audit.record("reply_approved");
    return entry;
  });
}

/**
 * Sends an approved answer. It checks the approval itself, so no caller can skip it.
 * The mock answers at once, so this can hold the lock while sending. A real integration
 * must use attempt records, like the publishing of posts.
 */
export function sendReply(scope: UserScope, provider: EngagementProvider, itemId: string, now = new Date()): Promise<EngagementEntry> {
  return change(scope, itemId, async (tx, { item, draft }) => {
    const approval = draft && (await tx.approvals.active("engagement", draft.id));
    if (!approval || approval.contentHash !== replyHash(item, draft)) {
      throw new RuleError("conflict", "This answer needs your approval first.");
    }
    const { externalId } = await provider.send({ draftId: draft.id, kind: item.kind, body: draft.body });
    await tx.engagement.updateDraft(draft.id, { status: "sent", externalId, sentAt: now });
    await tx.audit.record("reply_sent_mock");
    return (await tx.engagement.get(itemId))!;
  });
}
