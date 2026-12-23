import type { LinkedInPublisher } from "./linkedin.ts";

/**
 * Sends nothing. Used for the demo account and until a real LinkedIn account is connected.
 * Tags in the post text simulate problems: #mock-fail, #mock-busy and #mock-timeout.
 */
export function mockLinkedIn(): LinkedInPublisher {
  const wasBusy = new Set<string>();
  return {
    async publish({ publicationId, body }) {
      if (body.includes("#mock-fail")) return { kind: "rejected", code: "content_rejected" };
      if (body.includes("#mock-timeout")) return { kind: "unknown", code: "timeout" };
      if (body.includes("#mock-busy") && !wasBusy.has(publicationId)) {
        wasBusy.add(publicationId);
        return { kind: "retry", code: "rate_limited", retryAfterMs: 45_000 };
      }
      return { kind: "published", externalId: `mock-${publicationId}` };
    },
  };
}
