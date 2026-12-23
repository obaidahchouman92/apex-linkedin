/** Candidate version, confirmed by the live test. See docs/LINKEDIN_API.md. */
export const LINKEDIN_VERSION = "202611";

const TIMEOUT_MS = 20_000;

export type Member = { sub: string; name: string };
/** `errorCode` is LinkedIn's short code, never its message. A status of 0 means that no answer arrived. */
export type LinkedInAnswer = { status: number; errorCode: string | null };

async function errorCode(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
  return typeof body?.code === "string" && /^[A-Z][A-Z0-9_]{1,60}$/.test(body.code) ? body.code : null;
}

/** Reads who the token belongs to. */
export async function readMember(token: string, fetcher: typeof fetch = fetch): Promise<LinkedInAnswer & { member: Member | null }> {
  try {
    const response = await fetcher("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return { status: response.status, errorCode: await errorCode(response), member: null };
    const { sub, name } = (await response.json()) as Record<string, unknown>;
    const valid = typeof sub === "string" && /^[\w-]+$/.test(sub);
    return { status: response.status, errorCode: null, member: valid ? { sub, name: typeof name === "string" ? name : "" } : null };
  } catch {
    return { status: 0, errorCode: null, member: null };
  }
}

/**
 * Sends one text post that only connections can see. It never tries again.
 * `unknown` means that the post may exist, so somebody must check LinkedIn.
 */
export async function postToConnections(
  token: string,
  author: string,
  text: string,
  fetcher: typeof fetch = fetch,
): Promise<LinkedInAnswer & { outcome: "published" | "rejected" | "unknown"; postId: string | null }> {
  try {
    const response = await fetcher("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Linkedin-Version": LINKEDIN_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        author: `urn:li:person:${author}`,
        commentary: text,
        visibility: "CONNECTIONS",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { status } = response;
    if (status === 201) return { status, errorCode: null, outcome: "published", postId: response.headers.get("x-restli-id") };
    // Only a 4xx answer proves that no post was created.
    const outcome = status >= 400 && status < 500 ? "rejected" : "unknown";
    return { status, errorCode: await errorCode(response), outcome, postId: null };
  } catch {
    return { status: 0, errorCode: null, outcome: "unknown", postId: null };
  }
}
