import { type Db, schema, userScope } from "@apex/db";
import { approvePost, createPost, postHash, submitPost } from "./posts.ts";

/** Test data only. */
export async function addUser(db: Db, isDemo = false) {
  const id = crypto.randomUUID();
  await db.insert(schema.user).values({ id, name: "Test", email: `${id}@example.com`, emailVerified: true, isDemo });
  return userScope(db, id);
}

/** A post that the user approved for publishing as soon as possible. */
export async function approvedPost(scope: Awaited<ReturnType<typeof addUser>>, body = "Hello LinkedIn", at = new Date()) {
  const draft = await createPost(scope, body);
  const pending = await submitPost(scope, draft.id, draft.revision);
  return approvePost(scope, pending.id, { contentHash: postHash(pending), localTime: null }, at);
}
