/** Confirmed by the live test. See docs/LINKEDIN_API.md. */
export const LINKEDIN_VERSION = "202611";

const TIMEOUT_MS = 20_000;
/** A file can take longer than a short request. */
const UPLOAD_TIMEOUT_MS = 60_000;

export type Member = { sub: string; name: string };
/** `errorCode` is LinkedIn's short code, never its message. A status of 0 means that no answer arrived. */
export type LinkedInAnswer = { status: number; errorCode: string | null };
export type Failure = LinkedInAnswer & { retryAfterMs: number | null; /** The request never left our server. */ notSent: boolean };
export type PostAnswer = Failure & { outcome: "published" | "rejected" | "unknown"; postId: string | null };
export type CallOptions = { fetcher?: typeof fetch; signal?: AbortSignal };

async function errorCode(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
  return typeof body?.code === "string" && /^[A-Z][A-Z0-9_]{1,60}$/.test(body.code) ? body.code : null;
}

function retryAfterMs(response: Response): number | null {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  // A wrong answer must not block a post for weeks.
  return ms > 0 ? Math.min(ms, 24 * 3_600_000) : null;
}

const NEVER_CONNECTED = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);
function noAnswer(error: unknown): Failure {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return { status: 0, errorCode: null, retryAfterMs: null, notSent: typeof cause === "string" && NEVER_CONNECTED.has(cause) };
}
async function failure(response: Response): Promise<Failure> {
  return { status: response.status, errorCode: await errorCode(response), retryAfterMs: retryAfterMs(response), notSent: false };
}

/** The signal also stops when our own time limit is over. Redirects are refused, because they could carry the token away. */
function request(url: string, token: string, init: RequestInit, { fetcher = fetch, signal }: CallOptions, timeout = TIMEOUT_MS) {
  signal?.throwIfAborted();
  const limit = AbortSignal.timeout(timeout);
  return fetcher(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) },
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
  });
}
const postJson = (url: string, token: string, body: object, options: CallOptions) =>
  request(
    url,
    token,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "Linkedin-Version": LINKEDIN_VERSION, "X-Restli-Protocol-Version": "2.0.0" },
      body: JSON.stringify(body),
    },
    options,
  );

/** Reads who the token belongs to. */
export async function readMember(token: string, fetcher: typeof fetch = fetch): Promise<LinkedInAnswer & { member: Member | null }> {
  try {
    const response = await request("https://api.linkedin.com/v2/userinfo", token, {}, { fetcher });
    if (!response.ok) return { status: response.status, errorCode: await errorCode(response), member: null };
    const { sub, name } = (await response.json()) as Record<string, unknown>;
    const valid = typeof sub === "string" && /^[\w-]+$/.test(sub);
    return { status: response.status, errorCode: null, member: valid ? { sub, name: typeof name === "string" ? name : "" } : null };
  } catch {
    return { status: 0, errorCode: null, member: null };
  }
}

/** The upload address comes from LinkedIn's answer, and the token goes there. So it must belong to LinkedIn. */
function isLinkedInAddress(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const { protocol, hostname, port, username } = new URL(value);
  return protocol === "https:" && !port && !username && (hostname === "linkedin.com" || hostname.endsWith(".linkedin.com"));
}

export type UploadAnswer = { ok: true; urn: string } | ({ ok: false } & Failure);

/** Uploads one image or document. A file alone is not visible to anyone, so every failure here is safe to try again. */
export async function uploadFile(
  token: string,
  author: string,
  type: "image" | "document",
  file: { bytes: Uint8Array; mimeType: string },
  options: CallOptions = {},
): Promise<UploadAnswer> {
  try {
    const start = await postJson(
      `https://api.linkedin.com/rest/${type}s?action=initializeUpload`,
      token,
      { initializeUploadRequest: { owner: `urn:li:person:${author}` } },
      options,
    );
    if (!start.ok) return { ok: false, ...(await failure(start)) };
    const { value } = (await start.json()) as { value?: Record<string, unknown> };
    const urn = value?.[type];
    const address = value?.uploadUrl;
    if (typeof urn !== "string" || !urn.startsWith(`urn:li:${type}:`) || !isLinkedInAddress(address)) {
      return { ok: false, status: 0, errorCode: "UNEXPECTED_ANSWER", retryAfterMs: null, notSent: false };
    }
    const body = file.bytes as Uint8Array<ArrayBuffer>;
    const init = { method: "PUT", headers: { "Content-Type": file.mimeType }, body };
    const upload = await request(address, token, init, options, UPLOAD_TIMEOUT_MS);
    return upload.ok ? { ok: true, urn } : { ok: false, ...(await failure(upload)) };
  } catch (error) {
    return { ok: false, ...noAnswer(error) };
  }
}

export type PostContent = { id: string; title?: string; altText?: string };

/**
 * Sends one post that only connections can see. It never tries again.
 * `unknown` means that the post may exist, so somebody must check LinkedIn.
 */
export async function postToConnections(
  token: string,
  author: string,
  commentary: string,
  { media, ...options }: CallOptions & { media?: PostContent | undefined } = {},
): Promise<PostAnswer> {
  try {
    const response = await postJson(
      "https://api.linkedin.com/rest/posts",
      token,
      {
        author: `urn:li:person:${author}`,
        commentary,
        visibility: "CONNECTIONS",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(media && { content: { media } }),
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      },
      options,
    );
    const { status } = response;
    if (status === 201) {
      return { status, errorCode: null, retryAfterMs: null, notSent: false, outcome: "published", postId: response.headers.get("x-restli-id") };
    }
    // Only a 4xx answer proves that no post was created. 408 and 409 can also mean that a post is still being saved.
    const refused = status >= 400 && status < 500 && status !== 408 && status !== 409;
    return { ...(await failure(response)), outcome: refused ? "rejected" : "unknown", postId: null };
  } catch (error) {
    return { ...noAnswer(error), outcome: "unknown", postId: null };
  }
}
