import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import type { PublishInput } from "./linkedin.ts";
import { officialLinkedIn, toLittleText } from "./official-linkedin.ts";
import { sealToken } from "./token-box.ts";

const TOKEN = "secret-access-token";
const tokenKey = { key: randomBytes(32), version: 1 };
const file = new TextEncoder().encode("file bytes");
const files = new Map([["file-1", file]]);
const storage = {
  put: async () => {},
  remove: async () => {},
  get: async (key: string) => files.get(key) ?? Promise.reject(new Error("No such file")),
};
const UPLOAD = "https://www.linkedin.com/dms-uploads/abc";

type Answer = () => Response | Promise<Response>;
const created: Answer = () => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:1" } });
const slot = (field: string, uploadUrl = UPLOAD): Answer => () =>
  Response.json({ value: { uploadUrl, [field]: `urn:li:${field}:9`, uploadUrlExpiresAt: 1 } });

let calls: { url: string; init: RequestInit }[];
let logs: unknown[];
beforeEach(() => {
  calls = [];
  logs = [];
});

/** LinkedIn answers with the given results in order. */
function publisher(...answers: Answer[]) {
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return (answers.shift() ?? created)();
  }) as typeof fetch;
  return officialLinkedIn({ storage, tokenKey, fetcher, log: (details) => void logs.push(details) });
}

const connection = (change = {}) => ({
  memberId: "abc",
  expiresAt: new Date(Date.now() + 86_400_000),
  invalid: false,
  token: sealToken(TOKEN, "user-1:abc", tokenKey),
  ...change,
});
const image = { kind: "image" as const, mimeType: "image/png", sha256: createHash("sha256").update(file).digest("hex"), storageKey: "file-1", altText: "A chart" };
const input = (change: Partial<PublishInput> = {}): PublishInput => ({
  publicationId: "p1",
  userId: "user-1",
  body: "Hello",
  targetAccount: "urn:li:person:abc",
  media: null,
  connection: connection(),
  signal: new AbortController().signal,
  ...change,
});
const sent = (index: number) => JSON.parse(String(calls[index]!.init.body));

describe("the post", () => {
  it("sends text to connections only", async () => {
    expect(await publisher().publish(input())).toEqual({ kind: "published", externalId: "urn:li:share:1" });
    expect(calls).toHaveLength(1);
    expect(sent(0)).toMatchObject({ author: "urn:li:person:abc", commentary: "Hello", visibility: "CONNECTIONS" });
    expect(sent(0)).not.toHaveProperty("content");
    expect(new Headers(calls[0]!.init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("escapes characters with a special meaning, and keeps hashtags", () => {
    expect(toLittleText("Plan (v2) *now* a_b {x} [y] <z> @me ~ | \\")).toBe(
      "Plan \\(v2\\) \\*now\\* a\\_b \\{x\\} \\[y\\] \\<z\\> \\@me \\~ \\| \\\\",
    );
    expect(toLittleText("#Growth and #KMU2027\n#über C# #1 # https://x.test/#top")).toBe(
      "#Growth and #KMU2027\n#über C\\# #1 \\# https://x.test/\\#top",
    );
    expect(toLittleText("@[Fake](urn:li:person:1)")).toBe("\\@\\[Fake\\]\\(urn:li:person:1\\)");
  });

  it("keeps hashtags in brackets or quotes, and with accents of every kind", () => {
    expect(toLittleText('(#growth) "#sales" [#ai]')).toBe('\\(#growth\\) "#sales" \\[#ai\\]');
    // The accent can be a separate character, for example in text copied from a Mac.
    expect(toLittleText("#Cafe\u0301 #हिन्दी")).toBe("#Cafe\u0301 #हिन्दी");
    expect(toLittleText("#tag_name a#b &#39;")).toBe("#tag\\_name a\\#b &\\#39;");
  });

  it("escapes the text exactly once, also when the same post is sent again", async () => {
    const body = "Save 4 hours (really) a_week \\ #automation";
    const expected = "Save 4 hours \\(really\\) a\\_week \\\\ #automation";
    const service = publisher(() => new Response(null, { status: 429 }), created);
    const post = input({ body });
    expect((await service.publish(post)).kind).toBe("retry");
    expect((await service.publish(post)).kind).toBe("published");
    expect([sent(0).commentary, sent(1).commentary]).toEqual([expected, expected]);
    // What the user wrote and approved stays as it was.
    expect(post.body).toBe(body);
    // Removing one layer of escaping, as LinkedIn does, gives back the approved text.
    expect(sent(0).commentary.replace(/\\(.)/g, "$1")).toBe(body);
  });

  it("does not escape the description of an image, which is plain text", async () => {
    await publisher(slot("image"), () => new Response(null, { status: 201 })).publish(input({ media: { ...image, altText: "A chart (2026)" } }));
    expect(sent(2).content.media.altText).toBe("A chart (2026)");
  });

  it("uploads an image first, then posts it with its description", async () => {
    const result = await publisher(slot("image"), () => new Response(null, { status: 201 })).publish(input({ media: image }));
    expect(result.kind).toBe("published");
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ["POST", "https://api.linkedin.com/rest/images?action=initializeUpload"],
      ["PUT", UPLOAD],
      ["POST", "https://api.linkedin.com/rest/posts"],
    ]);
    expect(sent(0)).toEqual({ initializeUploadRequest: { owner: "urn:li:person:abc" } });
    expect(Buffer.from(calls[1]!.init.body as Uint8Array).equals(file)).toBe(true);
    expect(sent(2).content).toEqual({ media: { id: "urn:li:image:9", altText: "A chart" } });
  });

  it("sends a carousel as a document with a title", async () => {
    const carousel = { ...image, kind: "carousel" as const, mimeType: "application/pdf", altText: "Five steps" };
    await publisher(slot("document"), () => new Response(null, { status: 201 })).publish(input({ media: carousel }));
    expect(calls[0]!.url).toBe("https://api.linkedin.com/rest/documents?action=initializeUpload");
    expect(sent(2).content).toEqual({ media: { id: "urn:li:document:9", title: "Five steps" } });
  });
});

describe("refusals before anything is sent", () => {
  it.each([
    ["no connection", { connection: null }, "connection_expired"],
    ["an expired token", { connection: connection({ expiresAt: new Date(Date.now() - 1) }) }, "connection_expired"],
    ["a connection that LinkedIn refused before", { connection: connection({ invalid: true }) }, "connection_expired"],
    ["a token of another user", { userId: "user-2" }, "connection_expired"],
    ["another LinkedIn account than the approved one", { targetAccount: "urn:li:person:other" }, "account_changed"],
    ["a file that differs from the approved one", { media: { ...image, sha256: "0".repeat(64) } }, "media_unavailable"],
  ])("refuses %s", async (_name, change, code) => {
    expect(await publisher().publish(input(change))).toEqual({ kind: "rejected", code });
    expect(calls).toHaveLength(0);
  });

  it("tries again later when our own storage fails", async () => {
    expect(await publisher().publish(input({ media: { ...image, storageKey: "gone" } }))).toMatchObject({ kind: "retry" });
    expect(calls).toHaveLength(0);
  });

  it.each(["https://evil.test/upload", "http://www.linkedin.com/upload", "https://linkedin.com.evil.test/x", "https://notlinkedin.com/x"])(
    "never sends the token or the file to %s",
    async (address) => {
      expect(await publisher(slot("image", address)).publish(input({ media: image }))).toMatchObject({ kind: "retry" });
      expect(calls).toHaveLength(1);
    },
  );
});

describe("problems", () => {
  const status = (code: number, headers = {}): Answer => () => Response.json({ message: `bad ${TOKEN}`, code: "SOME_CODE" }, { status: code, headers });
  const lost: Answer = () => Promise.reject(new Error(`socket ${TOKEN}`));
  const refused: Answer = () => Promise.reject(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }));

  it.each([
    ["401", status(401), { kind: "rejected", code: "connection_expired" }],
    ["403", status(403), { kind: "rejected", code: "not_allowed" }],
    ["422", status(422), { kind: "rejected", code: "content_rejected" }],
    ["426", status(426), { kind: "rejected", code: "not_allowed" }],
    ["429", status(429, { "retry-after": "120" }), { kind: "retry", code: "rate_limited", retryAfterMs: 120_000 }],
    ["409", status(409), { kind: "unknown", code: "interrupted" }],
    ["500", status(500), { kind: "unknown", code: "interrupted" }],
    ["503", status(503), { kind: "unknown", code: "interrupted" }],
    ["a lost connection", lost, { kind: "unknown", code: "interrupted" }],
    ["a connection that was never made", refused, { kind: "retry", code: "unavailable" }],
  ])("handles %s while posting", async (_name, answer, expected) => {
    expect(await publisher(answer).publish(input())).toEqual(expected);
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
  });

  it.each([
    ["500", status(500), { kind: "retry", code: "unavailable" }],
    ["a lost connection", lost, { kind: "retry", code: "unavailable" }],
    ["401", status(401), { kind: "rejected", code: "connection_expired" }],
    ["400", status(400), { kind: "rejected", code: "content_rejected" }],
  ])("can say that nothing was posted after %s during the upload", async (_name, answer, expected) => {
    expect(await publisher(answer).publish(input({ media: image }))).toEqual(expected);
    calls = [];
    expect(await publisher(slot("image"), answer).publish(input({ media: image }))).toEqual(expected);
    expect(calls).toHaveLength(2);
  });

  it("understands a Retry-After date", async () => {
    const date = new Date(Date.now() + 300_000).toUTCString();
    const result = await publisher(status(429, { "retry-after": date })).publish(input());
    expect(result).toMatchObject({ kind: "retry", code: "rate_limited" });
    expect((result as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(290_000);
  });

  it("does not post any more after it was stopped", async () => {
    const stop = new AbortController();
    const uploaded: Answer = () => (stop.abort(), new Response(null, { status: 201 }));
    const result = await publisher(slot("image"), uploaded).publish(input({ media: image, signal: stop.signal }));
    expect(result.kind).toBe("retry");
    expect(calls).toHaveLength(2);
  });
});
