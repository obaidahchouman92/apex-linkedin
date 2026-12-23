"use client";

import { MAX_UPLOAD_BYTES } from "@apex/shared";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "The email address or password is not correct.",
  EMAIL_NOT_VERIFIED: "Confirm your email address first. Check your inbox for the link.",
  INVALID_PASSWORD: "The password is not correct.",
  PASSWORD_TOO_SHORT: "Use at least 12 characters for your password.",
  PASSWORD_TOO_LONG: "Use at most 128 characters for your password.",
  INVALID_CODE: "That code is not valid, or it was already used. Wait for the next code and try again.",
  INVALID_BACKUP_CODE: "That recovery code is not valid, or it was already used.",
  INVALID_TWO_FACTOR_COOKIE: "This sign-in has expired. Start again with your password.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "Too many wrong codes. Start again with your password.",
  ACCOUNT_TEMPORARILY_LOCKED: "Too many wrong codes. Try again in 15 minutes.",
  INVALID_TOKEN: "This link has expired or was already used.",
};

export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown; form?: FormData } = {}): Promise<ApiResult<T>> {
  // Checked before sending. The connection closes early for a file that is too large, and then the real reason is lost.
  const file = options.form?.get("file");
  if (file instanceof File && file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: "This file is too large. The limit is 10 MB." };
  }
  try {
    const response = await fetch(`/api/${path}`, {
      method: options.method ?? (options.body === undefined && !options.form ? "GET" : "POST"),
      ...(options.form && { body: options.form }),
      ...(options.body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) }),
    });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (response.ok) return { ok: true, data: data as T };
    const fallback =
      response.status === 429 ? "Too many attempts. Wait a little and try again." : "Something went wrong. Try again.";
    return {
      ok: false,
      status: response.status,
      error: MESSAGES[data?.code] ?? (typeof data?.error === "string" ? data.error : (data?.message ?? fallback)),
    };
  } catch {
    return { ok: false, status: 0, error: "We could not reach the server. Check your connection and try again." };
  }
}
