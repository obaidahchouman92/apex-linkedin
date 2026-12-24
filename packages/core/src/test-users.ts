import { type Db, schema, type UserScope, userScope } from "@apex/db";
import { approvePost, createPost, postHash, setPostTarget, submitPost } from "./posts.ts";
import { publishDuePost } from "./publishing.ts";

/** Test data only. */
export async function addUser(db: Db, isDemo = false) {
  const id = crypto.randomUUID();
  await db.insert(schema.user).values({ id, name: "Test", email: `${id}@example.com`, emailVerified: true, isDemo });
  return userScope(db, id);
}

/** A connection with a made-up token. */
export async function addConnection(scope: UserScope, memberId = "member-1", from = new Date()) {
  const expiresAt = new Date(from.getTime() + 60 * 86_400_000);
  const token = { tokenCiphertext: "sealed", tokenNonce: "nonce", tokenKeyVersion: 1 };
  await scope.linkedIn.save({ memberId, memberName: "Test Member", scopes: "w_member_social", expiresAt, ...token });
}

/** A post that a pretend LinkedIn accepted as a real one. */
export async function publishForReal(db: Db, scope: UserScope, body: string, at = new Date()): Promise<string> {
  await addConnection(scope, "member-1", at);
  const draft = await createPost(scope, body);
  const target = await setPostTarget(scope, draft.id, draft.revision, "official");
  const pending = await submitPost(scope, draft.id, target.revision);
  await approvePost(scope, draft.id, { contentHash: postHash(pending), localTime: null }, at);
  const official = { publish: async () => ({ kind: "published" as const, externalId: "urn:li:share:1" }) }
  await publishDuePost({ db, publishers: { official }, realPublishing: { enabled: true, allowlist: ["*"] }, now: () => at }, draft.id);
  return draft.id;
};

/** A post that the user approved for publishing as soon as possible. */
export async function approvedPost(scope: Awaited<ReturnType<typeof addUser>>, body = "Hello LinkedIn", at = new Date()) {
  const draft = await createPost(scope, body);
  const pending = await submitPost(scope, draft.id, draft.revision);
  return approvePost(scope, pending.id, { contentHash: postHash(pending), localTime: null }, at);
}
