import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { linkedInConnector } from "./linkedin-connector.ts";
import { openToken, sealToken, type TokenKey } from "./token-box.ts";

const tokenKey: TokenKey = { key: randomBytes(32), version: 1 };
const TOKEN = "secret-access-token";

describe("token encryption", () => {
  it("gives back the token, and never stores it readable", () => {
    const sealed = sealToken(TOKEN, "user:member", tokenKey);
    expect(openToken(sealed, "user:member", tokenKey)).toBe(TOKEN);
    expect(JSON.stringify(sealed)).not.toContain(TOKEN);
    expect(sealed.keyVersion).toBe(1);
  });

  it("uses a new nonce every time", () => {
    const sealed = Array.from({ length: 200 }, () => sealToken(TOKEN, "u", tokenKey));
    expect(new Set(sealed.map((s) => s.nonce)).size).toBe(200);
    expect(new Set(sealed.map((s) => s.ciphertext)).size).toBe(200);
  });

  it("refuses a changed token, another owner, another key and another key version", () => {
    const sealed = sealToken(TOKEN, "user-a", tokenKey);
    const bytes = Buffer.from(sealed.ciphertext, "base64");
    bytes[0]! ^= 1;
    expect(() => openToken({ ...sealed, ciphertext: bytes.toString("base64") }, "user-a", tokenKey)).toThrow();
    expect(() => openToken(sealed, "user-b", tokenKey)).toThrow();
    expect(() => openToken(sealed, "user-a", { key: randomBytes(32), version: 1 })).toThrow();
    expect(() => openToken(sealed, "user-a", { ...tokenKey, version: 2 })).toThrow();
    // A shortened check value would be easier to guess.
    const short = Buffer.from(sealed.ciphertext, "base64").subarray(0, 8).toString("base64");
    expect(() => openToken({ ...sealed, ciphertext: short }, "user-a", tokenKey)).toThrow();
  });
});

describe("connecting an account", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  function connector(answers: Record<string, () => Response | Promise<Response>>) {
    const calls: { url: string; init: RequestInit }[] = [];
    const logs: unknown[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return answers[new URL(url).pathname]!();
    }) as typeof fetch;
    const client = linkedInConnector({
      clientId: "client",
      clientSecret: "client-secret",
      redirectUri: "https://app.test/api/linkedin/callback",
      tokenKey,
      fetcher,
      now: () => now,
      log: (details) => void logs.push(details),
    });
    return { client, calls, logs };
  }
  const token = (extra = {}) => () =>
    Response.json({ access_token: TOKEN, expires_in: 5_184_000, scope: "openid,profile,w_member_social", ...extra });
  const member = () => Response.json({ sub: "abc", name: "Test Person" });

  it("asks only for the permissions we need", () => {
    const url = new URL(connector({}).client.authorizeUrl("the-state"));
    expect(url.origin + url.pathname).toBe("https://www.linkedin.com/oauth/v2/authorization");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: "client",
      redirect_uri: "https://app.test/api/linkedin/callback",
      state: "the-state",
      scope: "openid profile w_member_social",
    });
  });

  it("exchanges the code and returns only an encrypted token", async () => {
    const { client, calls } = connector({ "/oauth/v2/accessToken": token(), "/v2/userinfo": member });
    const account = await client.connect("the-code", "user-1");
    expect(account).toMatchObject({ memberId: "abc", memberName: "Test Person", expiresAt: new Date("2027-02-20T12:00:00Z") });
    expect(JSON.stringify(account)).not.toContain(TOKEN);
    expect(openToken(account!.token, "user-1:abc", tokenKey)).toBe(TOKEN);
    expect(() => openToken(account!.token, "user-2:abc", tokenKey)).toThrow();
    // The secret goes in the body, never in the address.
    expect(calls[0]!.url).toBe("https://www.linkedin.com/oauth/v2/accessToken");
    expect(Object.fromEntries(new URLSearchParams(String(calls[0]!.init.body)))).toEqual({
      grant_type: "authorization_code",
      code: "the-code",
      client_id: "client",
      client_secret: "client-secret",
      redirect_uri: "https://app.test/api/linkedin/callback",
    });
  });

  it.each([
    ["a refused code", { "/oauth/v2/accessToken": () => Response.json({ error: "invalid_request" }, { status: 401 }) }],
    ["a missing posting permission", { "/oauth/v2/accessToken": token({ scope: "openid profile" }), "/v2/userinfo": member }],
    ["an answer without a lifetime", { "/oauth/v2/accessToken": token({ expires_in: undefined }), "/v2/userinfo": member }],
    ["an unknown member", { "/oauth/v2/accessToken": token(), "/v2/userinfo": () => new Response(null, { status: 401 }) }],
    ["a lost connection", { "/oauth/v2/accessToken": () => Promise.reject(new Error(`failed ${TOKEN}`)) }],
  ])("returns nothing after %s, and logs no secret", async (_name, answers) => {
    const { client, logs } = connector(answers as Record<string, () => Response>);
    expect(await client.connect("the-code", "user-1")).toBeNull();
    expect(logs).toHaveLength(1);
    for (const secret of [TOKEN, "the-code", "client-secret"]) expect(JSON.stringify(logs)).not.toContain(secret);
  });
});
