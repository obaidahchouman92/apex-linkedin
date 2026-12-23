import { expect, it } from "vitest";
import { postToConnections, readMember } from "./linkedin-api.ts";

const TOKEN = "secret-token";
function fake(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => (calls.push({ url, init }), answer())) as typeof fetch;
  return { calls, fetcher };
}

it("reads the member that the token belongs to", async () => {
  const { calls, fetcher } = fake(() => Response.json({ sub: "abc_-1", name: "Test Person", email: "x@example.com" }));
  expect(await readMember(TOKEN, fetcher)).toEqual({ status: 200, errorCode: null, member: { sub: "abc_-1", name: "Test Person" } });
  expect(calls[0]!.url).toBe("https://api.linkedin.com/v2/userinfo");
  expect((await readMember(TOKEN, fake(() => Response.json({ sub: "a:b/c" })).fetcher)).member).toBeNull();
});

it("sends one post to connections only", async () => {
  const { calls, fetcher } = fake(() => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:1" } }));
  expect(await postToConnections(TOKEN, "abc", "Hello", { fetcher })).toMatchObject({ outcome: "published", postId: "urn:li:share:1" });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("https://api.linkedin.com/rest/posts");
  expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ author: "urn:li:person:abc", commentary: "Hello", visibility: "CONNECTIONS" });
});

it.each([
  [403, "rejected"],
  [422, "rejected"],
  [429, "rejected"],
  [500, "unknown"],
  [504, "unknown"],
])("treats status %i as %s, without a second attempt", async (status, outcome) => {
  const { calls, fetcher } = fake(() => Response.json({ code: "ACCESS_DENIED", message: `bad ${TOKEN}` }, { status }));
  const result = await postToConnections(TOKEN, "abc", "Hello", { fetcher });
  expect(result).toEqual({ status, errorCode: "ACCESS_DENIED", outcome, postId: null, retryAfterMs: null, notSent: false });
  expect(calls).toHaveLength(1);
});

it("treats a lost connection as unknown and never repeats the token", async () => {
  const { calls, fetcher } = fake(() => Promise.reject(new Error(`socket closed ${TOKEN}`)));
  const result = await postToConnections(TOKEN, "abc", "Hello", { fetcher });
  expect(result.notSent).toBe(false);
  expect(result.outcome).toBe("unknown");
  expect(calls).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain(TOKEN);
});
