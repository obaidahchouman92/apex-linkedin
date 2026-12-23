import { expect, it } from "vitest";
import { readHealth, sharedHealth } from "./health.ts";

const reply = (status: number, body: unknown) => (async () => Response.json(body, { status })) as typeof fetch;

it("returns only ok or unavailable, whatever the API says", async () => {
  expect(await readHealth("http://api", reply(200, { status: "ok", version: "1.2.3" }))).toEqual({ status: "ok" });
  expect(await readHealth("http://api", reply(503, { error: "postgres down" }))).toEqual({ status: "unavailable" });
});

it("reports unavailable when the API is unreachable or not configured", async () => {
  const broken = (async () => {
    throw new Error("ENOTFOUND api.railway.internal");
  }) as typeof fetch;
  expect(await readHealth("http://api", broken)).toEqual({ status: "unavailable" });
  expect(await readHealth(undefined)).toEqual({ status: "unavailable" });
});

it("asks the API once for many visitors, and again after a few seconds", async () => {
  let calls = 0;
  let time = 0;
  const read = sharedHealth(async () => ({ status: ++calls === 1 ? "ok" : "unavailable" }), () => time);
  expect(await Promise.all([read(), read(), read()])).toEqual(Array(3).fill({ status: "ok" }));
  expect(calls).toBe(1);
  time = 5_000;
  expect(await read()).toEqual({ status: "unavailable" });
  expect(calls).toBe(2);
});
