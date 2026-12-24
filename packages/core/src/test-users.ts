import { type Db, schema, type UserScope, userScope } from "@apex/db";
import { approvePost, createPost, postHash, submitPost } from "./posts.ts";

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

/** A post that the user approved for publishing as soon as possible. */
export async function approvedPost(scope: Awaited<ReturnType<typeof addUser>>, body = "Hello LinkedIn", at = new Date()) {
  const draft = await createPost(scope, body);
  const pending = await submitPost(scope, draft.id, draft.revision);
  return approvePost(scope, pending.id, { contentHash: postHash(pending), localTime: null }, at);
}
