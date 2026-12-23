import type { Auth } from "@apex/auth";
import type { FastifyInstance } from "fastify";

/** Every other Better Auth endpoint stays unreachable. */
const ALLOWED = new Set([
  "sign-up/email",
  "sign-in/email",
  "sign-out",
  "send-verification-email",
  "verify-email-token",
  "request-password-reset",
  "reset-password",
  "change-password",
  "two-factor/enable",
  "two-factor/verify-totp",
  "two-factor/verify-backup-code",
  "two-factor/disable",
  "two-factor/generate-backup-codes",
]);

/** The session token belongs only in the HttpOnly cookie, so page scripts can never read it. */
function withoutTokens(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutTokens);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "token")
      .map(([key, inner]) => [key, withoutTokens(inner)]),
  );
}

export function authRoutes(app: FastifyInstance, auth: Auth, appUrl: string) {
  app.post<{ Params: { "*": string } }>("/api/auth/*", async (request, reply) => {
    const path = request.params["*"];
    if (!ALLOWED.has(path)) return reply.code(404).send({ error: "Not found." });

    const headers = new Headers({ "content-type": "application/json" });
    for (const name of ["cookie", "origin", "user-agent", "x-client-ip"]) {
      const value = request.headers[name];
      if (typeof value === "string") headers.set(name, value);
    }
    const response = await auth.handler(
      new Request(`${appUrl}/api/auth/${path}`, { method: "POST", headers, body: JSON.stringify(request.body ?? {}) }),
    );

    reply.code(response.status);
    for (const cookie of response.headers.getSetCookie()) reply.header("set-cookie", cookie);
    const retryAfter = response.headers.get("retry-after") ?? response.headers.get("x-retry-after");
    if (retryAfter) reply.header("retry-after", retryAfter);
    const text = await response.text();
    if (response.status >= 500) {
      request.log.error({ path, status: response.status }, "auth request failed");
      return reply.send({ error: "Something went wrong." });
    }
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON, so there is nothing useful for the browser.
    }
    // Only ever a JSON object. Fastify turns a returned object into JSON, never into HTML or plain text.
    return body !== null && typeof body === "object" ? withoutTokens(body) : {};
  });
}
