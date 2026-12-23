import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type TokenKey = { key: Uint8Array; version: number };
/** What the database stores. Useless without the key, which lives only in the service settings. */
export type SealedToken = { ciphertext: string; nonce: string; keyVersion: number };

const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** The owner and the key version are part of the check, so a stored token cannot be moved to another user. */
const context = (owner: string, version: number) => Buffer.from(JSON.stringify([version, owner]));

export function sealToken(token: string, owner: string, { key, version }: TokenKey): SealedToken {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(context(owner, version));
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext: ciphertext.toString("base64"), nonce: nonce.toString("base64"), keyVersion: version };
}

/** Throws when anything was changed, or when the token was sealed with another key. */
export function openToken(sealed: SealedToken, owner: string, { key, version }: TokenKey): string {
  if (sealed.keyVersion !== version) throw new Error("The token uses another key version");
  const bytes = Buffer.from(sealed.ciphertext, "base64");
  if (bytes.length <= TAG_BYTES) throw new Error("The token is not complete");
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(sealed.nonce, "base64"), { authTagLength: TAG_BYTES });
  decipher.setAAD(context(owner, version));
  decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
  return Buffer.concat([decipher.update(bytes.subarray(0, -TAG_BYTES)), decipher.final()]).toString("utf8");
}

/** Who a LinkedIn token belongs to: our user and their LinkedIn account. */
export const tokenOwner = (userId: string, memberId: string) => `${userId}:${memberId}`;
