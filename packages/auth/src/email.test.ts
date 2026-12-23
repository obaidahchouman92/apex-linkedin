import { expect, it } from "vitest";
import { resendSender } from "./email.ts";

const email = { to: "person@example.com", subject: "Hi", text: "secret-link" };

function stub(statuses: number[]) {
  const keys: (string | null)[] = [];
  const fetcher = (async (_url: unknown, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("idempotency-key"));
    return new Response(null, { status: statuses.shift() ?? 200 });
  }) as unknown as typeof fetch;
  return { fetcher, keys };
}

it("retries temporary failures with the same idempotency key", async () => {
  const { fetcher, keys } = stub([500, 429, 200]);
  await resendSender("key", "from@example.com", fetcher, 1).send(email);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(1);
});

it("does not retry a rejected request, and the error reveals nothing private", async () => {
  const { fetcher, keys } = stub([422]);
  const error = await resendSender("key", "from@example.com", fetcher, 1).send(email).catch(String);
  expect(keys).toHaveLength(1);
  expect(error).not.toMatch(/person@example\.com|secret-link|key/);
});
