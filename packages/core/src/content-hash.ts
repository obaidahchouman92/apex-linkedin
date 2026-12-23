import { createHash } from "node:crypto";

export type ApprovedContent = {
  body: string;
  /** Checksums of attached files, in display order. */
  media: string[];
  provider: string;
  targetAccount: string;
};

/** A fingerprint of everything the user approves. If any part changes, so does the fingerprint. */
export function contentHash({ body, media, provider, targetAccount }: ApprovedContent): string {
  // A JSON list keeps the parts apart, so moving text from one part to another gives a different result.
  return createHash("sha256").update(JSON.stringify([1, body, media, provider, targetAccount])).digest("hex");
}
