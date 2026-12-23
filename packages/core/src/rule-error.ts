/** A business rule said no. The message is safe to show to the user. */
export class RuleError extends Error {
  constructor(
    readonly code: "not_found" | "conflict" | "invalid" | "limit" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}
