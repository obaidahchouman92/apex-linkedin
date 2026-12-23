import { RuleError } from "@apex/core";
import type { z } from "zod";

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly publicMessage: string,
  ) {
    super(publicMessage);
  }
}

const RULE_STATUS = { not_found: 404, conflict: 409, invalid: 422, limit: 429, unavailable: 503 } as const;

/** Returns what the user may see, or null for an unexpected error. */
export function publicError(error: unknown): HttpError | null {
  if (error instanceof HttpError) return error;
  if (error instanceof RuleError) return new HttpError(RULE_STATUS[error.code], error.message);
  return null;
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.join(".");
  throw new HttpError(400, field ? `${field}: ${issue?.message}` : "The request is not valid.");
}

/** Anything that is not a UUID cannot exist, so it gets the same answer as a missing item. */
export function idParam(params: unknown): string {
  const id = (params as { id?: unknown }).id;
  if (typeof id === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return id;
  throw new HttpError(404, "Not found.");
}
