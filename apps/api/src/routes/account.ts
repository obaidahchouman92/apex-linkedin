import { timeZoneInput } from "@apex/shared";
import type { FastifyInstance } from "fastify";
import type { SignedIn } from "../app.ts";
import { HttpError, parse } from "../errors.ts";

/** Many people share the demo account, so nobody may see or end the session of another visitor. */
function refuseDemo({ user }: SignedIn) {
  if (user.isDemo) throw new HttpError(403, "This is locked for the shared demo account. Register your own account to try it.");
}

export function accountRoutes(app: FastifyInstance) {
  app.get("/api/me", async (request) => {
    const { user } = request.requireUser();
    return {
      name: user.name,
      email: user.email,
      twoFactorEnabled: user.twoFactorEnabled ?? false,
      isDemo: user.isDemo ?? false,
      timeZone: user.timeZone ?? "UTC",
    };
  });

  app.put("/api/me/time-zone", async (request, reply) => {
    const { scope } = request.requireUser();
    await scope.account.setTimeZone(parse(timeZoneInput, request.body).timeZone);
    return reply.code(204).send();
  });

  /** Sent by the browser once, so the first schedule already uses the user's own clock. */
  app.put("/api/me/time-zone/device", async (request) => {
    const { scope } = request.requireUser();
    return { changed: await scope.account.setDeviceTimeZone(parse(timeZoneInput, request.body).timeZone) };
  });

  app.get("/api/sessions", async (request) => {
    const { scope, sessionId, user } = request.requireUser();
    const all = await scope.sessions.list();
    const sessions = user.isDemo ? all.filter((session) => session.id === sessionId) : all;
    return { sessions: sessions.map((session) => ({ ...session, current: session.id === sessionId })) };
  });

  app.delete<{ Params: { id: string } }>("/api/sessions/:id", async (request, reply) => {
    const { scope } = request.requireUser();
    refuseDemo(request.requireUser());
    if (!(await scope.sessions.revoke(request.params.id))) return reply.code(404).send({ error: "Not found." });
    await scope.audit.record("session_revoked");
    return reply.code(204).send();
  });

  app.delete("/api/sessions", async (request) => {
    const { scope, sessionId } = request.requireUser();
    refuseDemo(request.requireUser());
    const revoked = await scope.sessions.revokeOthers(sessionId);
    if (revoked > 0) await scope.audit.record("other_sessions_revoked");
    return { revoked };
  });

  app.get("/api/activity", async (request) => {
    const { scope } = request.requireUser();
    return { events: await scope.audit.list() };
  });
}
