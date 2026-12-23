import { createHmac } from "node:crypto";

const PREFIX = "h1:";

/** Keyed hash, so a stolen database is not enough to find a code. */
export function hashRecoveryCode(code: string, key: string): string {
  return PREFIX + createHmac("sha256", key).update(code.replace(/\s/g, "")).digest("base64url");
}

/**
 * Storage format for Better Auth. New codes are hashed. When a code is used, Better Auth
 * saves the remaining list again, and those entries are already hashed.
 * Codes never contain ":", so the prefix cannot be confused with a real code.
 */
export function recoveryCodeStorage(key: string) {
  return {
    encrypt: async (json: string) =>
      JSON.stringify((JSON.parse(json) as string[]).map((c) => (c.startsWith(PREFIX) ? c : hashRecoveryCode(c, key)))),
    // Hashes cannot be reversed. The security plugin hashes the user's input before the comparison.
    decrypt: async (stored: string) => stored,
  };
}
