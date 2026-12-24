import { createHash } from "node:crypto";
import { type Failure, postToConnections, type PostContent, uploadFile } from "./linkedin-api.ts";
import type { LinkedInLog } from "./linkedin-connector.ts";
import { type LinkedInPublisher, memberUrn, type PublishInput, type PublishMedia, type PublishResult } from "./linkedin.ts";
import type { FileStorage } from "./storage.ts";
import { openToken, type TokenKey, tokenOwner } from "./token-box.ts";

type Config = { storage: Pick<FileStorage, "get">; tokenKey: TokenKey; fetcher?: typeof fetch; log?: LinkedInLog };

const EXPIRED: PublishResult = { kind: "rejected", code: "connection_expired" };
const LATER: PublishResult = { kind: "retry", code: "unavailable" };

/**
 * LinkedIn's "little text format" gives some characters a meaning, such as a mention.
 * Everything is escaped, except a # that starts a hashtag: after a space, an opening bracket or a quote.
 * Call this once, right before sending. The app stores and approves the text without escapes.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format
 */
export function toLittleText(text: string): string {
  // The first part matches a hashtag and keeps it. The second part matches every other special character.
  return text.replace(/((?<![^\s([{"'“‘«„])#[\p{L}\p{N}\p{M}]+)|[\\|{}@[\]()<>#*_~]/gu, (found, hashtag?: string) => hashtag ?? `\\${found}`);
}

/** What an error answer means when we know that no post was created. */
function notPosted({ status, retryAfterMs }: Failure): PublishResult {
  if (status === 401) return EXPIRED;
  if (status === 403 || status === 426) return { kind: "rejected", code: "not_allowed" };
  if (status === 429) return { kind: "retry", code: "rate_limited", ...(retryAfterMs && { retryAfterMs }) };
  return status >= 400 && status < 500 ? { kind: "rejected", code: "content_rejected" } : LATER;
}

/** Publishes for real, through LinkedIn's official API. Whether a user may use this is decided before it is called. */
export function officialLinkedIn({ storage, tokenKey, fetcher = fetch, log = () => {} }: Config): LinkedInPublisher {
  /** The token is opened here, right before it is used, and is never returned or logged. */
  function readToken({ connection, userId }: PublishInput): string | null {
    if (!connection || connection.invalid || connection.expiresAt.getTime() <= Date.now()) return null;
    try {
      return openToken(connection.token, tokenOwner(userId, connection.memberId), tokenKey);
    } catch {
      log({ step: "stored token could not be opened" });
      return null;
    }
  }

  async function readFile(media: PublishMedia): Promise<Uint8Array | PublishResult> {
    let bytes: Uint8Array;
    try {
      bytes = await storage.get(media.storageKey);
    } catch {
      log({ step: "stored file could not be read" });
      return LATER;
    }
    // The approval covers this exact file.
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return sha256 === media.sha256 ? bytes : { kind: "rejected", code: "media_unavailable" };
  }

  return {
    async publish(input) {
      const { connection, targetAccount, media, body, signal } = input;
      if (connection && memberUrn(connection.memberId) !== targetAccount) return { kind: "rejected", code: "account_changed" };
      const token = readToken(input);
      if (!token || !connection) return EXPIRED;
      const author = connection.memberId;

      let content: PostContent | undefined;
      if (media) {
        const file = await readFile(media);
        if (!(file instanceof Uint8Array)) return file;
        const isDocument = media.kind === "carousel";
        const upload = await uploadFile(token, author, isDocument ? "document" : "image", { bytes: file, mimeType: media.mimeType }, { fetcher, signal });
        if (!upload.ok) {
          log({ step: "upload failed", status: upload.status, errorCode: upload.errorCode });
          return notPosted(upload);
        }
        content = { id: upload.urn, ...(isDocument ? { title: media.altText || "Document" } : media.altText && { altText: media.altText }) };
      }

      // Our time ran out during the upload. No post exists yet, so stopping here is safe.
      if (signal.aborted) return LATER;
      const answer = await postToConnections(token, author, toLittleText(body), { media: content, fetcher, signal });
      if (answer.outcome === "published") return { kind: "published", externalId: answer.postId ?? "not returned" };
      log({ step: "post failed", status: answer.status, errorCode: answer.errorCode });
      if (answer.outcome === "rejected" || answer.notSent) return notPosted(answer);
      return { kind: "unknown", code: "interrupted" };
    },
  };
}
