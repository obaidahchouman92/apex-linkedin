import type { Post, UserScope } from "@apex/db";
import { memberUrn } from "@apex/integrations";
import { RuleError } from "./rule-error.ts";

/** Set only in the server settings. Real publishing is off without it. */
export type RealPublishing = { enabled: boolean; allowlist: readonly string[] };
/** In the list, this means every account with a confirmed email. */
const EVERYONE = "*";
type Person = { email: string; emailVerified: boolean; isDemo: boolean };

/** The one rule for real publishing. The API and the worker both ask it. */
export function mayPublishForReal(policy: RealPublishing | undefined, { email, emailVerified, isDemo }: Person): boolean {
  if (policy?.enabled !== true || isDemo || !emailVerified) return false;
  return policy.allowlist.includes(EVERYONE) || policy.allowlist.includes(email.toLowerCase());
}

const WARN_DAYS = 7;
export function connectionStatus({ expiresAt, invalid }: { expiresAt: Date; invalid: boolean }, now = new Date()) {
  const left = expiresAt.getTime() - now.getTime();
  if (invalid || left <= 0) return "expired";
  return left < WARN_DAYS * 86_400_000 ? "expiring" : "active";
}

/** How the connected account is named in an approval. */
export async function connectedTarget(tx: UserScope, now: Date): Promise<string> {
  const connection = await tx.linkedIn.get();
  if (!connection || connectionStatus(connection, now) === "expired") {
    throw new RuleError("conflict", "Connect your LinkedIn account first.");
  }
  return memberUrn(connection.memberId);
}

/** Tells the user now, instead of failing later when nobody is looking. The worker checks everything again. */
export async function checkConnection(tx: UserScope, post: Post, publishAt: Date, now: Date): Promise<void> {
  if (post.provider !== "official") return;
  if ((await connectedTarget(tx, now)) !== post.targetAccount) {
    throw new RuleError("conflict", "You connected another LinkedIn account. Choose again where this post goes.");
  }
  if ((await tx.linkedIn.get())!.expiresAt <= publishAt) {
    throw new RuleError("invalid", "Your LinkedIn connection ends before this time. Connect it again first, or choose an earlier time.");
  }
}
