import { expect, it } from "vitest";
import { proxyToApi } from "./proxy-request.ts";

function capture(response = new Response(null, { status: 204 })) {
  const calls: { url: string; headers: Headers }[] = [];
  const fetcher = (async (url: URL, init: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init.headers) });
    return response;
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

it("replaces a fake client address and drops unknown headers", async () => {
  const { calls, fetcher } = capture();
  const headers = { "x-client-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2", "x-real-ip": "203.0.113.7", "x-evil": "1" };
  await proxyToApi(new Request("https://app.test/api/me?a=1", { headers }), "http://api:4000", fetcher);
  expect(calls[0]?.url).toBe("http://api:4000/api/me?a=1");
  expect(calls[0]?.headers.get("x-client-ip")).toBe("203.0.113.7");
  expect(calls[0]?.headers.has("x-forwarded-for")).toBe(false);
  expect(calls[0]?.headers.has("x-evil")).toBe(false);
});

it("cannot be used to reach another path or host", async () => {
  const { calls, fetcher } = capture();
  const response = await proxyToApi(new Request("https://app.test/api/../health"), "http://api:4000", fetcher);
  expect(response.status).toBe(404);
  await proxyToApi(new Request("https://app.test/api//evil.example/x"), "http://api:4000", fetcher);
  expect(calls.every((call) => new URL(call.url).host === "api:4000")).toBe(true);
});

it("keeps every cookie and hides unexpected response headers", async () => {
  const upstream = new Response("{}", { headers: [["set-cookie", "a=1"], ["set-cookie", "b=2"], ["server", "secret"]] });
  const response = await proxyToApi(new Request("https://app.test/api/me"), "http://api:4000", capture(upstream).fetcher);
  expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  expect(response.headers.has("server")).toBe(false);
});

it("answers 503 without details when the API is down", async () => {
  const broken = (async () => {
    throw new Error("ENOTFOUND api.railway.internal");
  }) as unknown as typeof fetch;
  const response = await proxyToApi(new Request("https://app.test/api/me"), "http://api:4000", broken);
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("railway");
});
