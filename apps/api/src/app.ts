import { type Auth, CLIENT_IP_HEADER } from "@apex/auth";
import type { Ai } from "@apex/ai";
import type { Logger } from "@apex/config";
import { type Db, type UserScope, userScope } from "@apex/db";
import { type EngagementProvider, type FileStorage, mockEngagement, type PageFetcher } from "@apex/integrations";
import { MAX_UPLOAD_BYTES } from "@apex/shared";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyBaseLogger, type FastifyRequest, LogController } from "fastify";
import type { Redis } from "ioredis";
import { HttpError, publicError } from "./errors.ts";
import { accountRoutes } from "./routes/account.ts";
import { authRoutes } from "./routes/auth.ts";
import { aiRoutes } from "./routes/ai.ts";
import { analyticsRoutes } from "./routes/analytics.ts";
import { assistantRoutes } from "./routes/assistant.ts";
import { brandRoutes } from "./routes/brand.ts";
import { engagementRoutes } from "./routes/engagement.ts";
import { type LinkedInDeps, linkedInRoutes } from "./routes/linkedin.ts";
import { mediaRoutes } from "./routes/media.ts";
import { postRoutes } from "./routes/posts.ts";
import { sourceRoutes } from "./routes/sources.ts";

export type AppDeps = {
  logger: Logger;
  /** Each check rejects when its service cannot be used. */
  checks: Record<string, () => Promise<void>>;
  db: Db;
  auth: Auth;
  appUrl: string;
  ai: Ai;
  storage: FileStorage;
  fetchPage: PageFetcher;
  /** Empty means that LinkedIn is not set up and real publishing is off. */
  linkedIn?: LinkedInDeps;
  /** Only a mock exists, because LinkedIn does not open comments and messages to us. */
  engagement?: EngagementProvider;
  /** Without Redis, request counts stay in memory. Laptop and tests only. */
  redis?: Redis;
};

type SessionUser = NonNullable<Awaited<ReturnType<Auth["api"]["getSession"]>>>["user"];
export type SignedIn = { user: SessionUser; sessionId: string; scope: UserScope };

declare module "fastify" {
  interface FastifyRequest {
    signedIn: SignedIn | null;
    /** Returns the verified user, or answers 401. */
    requireUser(): SignedIn;
  }
}

const CHECK_TIMEOUT_MS = 3_000;

function withTimeout(check: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Health check timed out")), CHECK_TIMEOUT_MS);
  });
  return Promise.race([check, timeout]).finally(() => clearTimeout(timer));
}

export async function buildApp(deps: AppDeps) {
  const { logger, checks, db, auth, appUrl, ai, storage, fetchPage, linkedIn = {}, engagement = mockEngagement(), redis } = deps;
  const app = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    bodyLimit: 1_048_576,
    logController: new LogController({ disableRequestLogging: true }),
  });

  // Users get a generic message. Details go to the redacted log.
  app.setErrorHandler((error, request, reply) => {
    const known = publicError(error);
    if (known) return reply.code(known.statusCode).send({ error: known.publicMessage });
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status === 413) return reply.code(413).send({ error: "This file is too large. The limit is 10 MB." });
    if (status === 429) return reply.code(429).send({ error: "Too many requests. Try again shortly." });
    if (status >= 500) request.log.error({ err: error }, "request failed");
    return reply.code(status).send({ error: status >= 500 ? "Something went wrong." : "The request is not valid." });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "Not found." }));

  app.get("/health", async (request, reply) => {
    const results = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        try {
          await withTimeout(check());
          return true;
        } catch (error) {
          request.log.error({ err: error, check: name }, "health check failed");
          return false;
        }
      }),
    );
    const healthy = results.every(Boolean);
    return reply.code(healthy ? 200 : 503).send({ status: healthy ? "ok" : "unavailable" });
  });

  await app.register(async (api) => {
    await api.register(rateLimit, {
      max: 300,
      timeWindow: "1 minute",
      ...(redis ? { redis } : {}),
      keyGenerator: (request: FastifyRequest) => String(request.headers[CLIENT_IP_HEADER] ?? "unknown"),
    });

    await api.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, parts: 6, fieldSize: 2_000 } });

    // A browser always sends Origin with a change. Another site cannot fake ours, which blocks CSRF.
    api.addHook("onRequest", async (request) => {
      if (request.method !== "GET" && request.headers.origin !== appUrl) {
        throw new HttpError(403, "This request is not allowed.");
      }
    });

    api.decorateRequest("signedIn", null);
    api.decorateRequest("requireUser", function (this: FastifyRequest) {
      if (!this.signedIn) throw new HttpError(401, "Sign in to continue.");
      return this.signedIn;
    });
    api.addHook("preHandler", async (request) => {
      if (request.url.startsWith("/api/auth/") || !request.headers.cookie) return;
      const found = await auth.api.getSession({
        headers: new Headers({ cookie: request.headers.cookie }),
        // Sessions end 7 days after sign-in. Extending them here would lose the new cookie.
        query: { disableRefresh: true },
      });
      if (found) {
        request.signedIn = { user: found.user, sessionId: found.session.id, scope: userScope(db, found.user.id) };
      }
    });
    api.addHook("onSend", async (_request, reply) => void reply.header("cache-control", "no-store"));

    authRoutes(api, auth, appUrl);
    accountRoutes(api);
    brandRoutes(api);
    postRoutes(api, storage);
    linkedInRoutes(api, linkedIn);
    aiRoutes(api, ai);
    sourceRoutes(api, { ai, fetchPage });
    mediaRoutes(api, { ai, storage });
    engagementRoutes(api, { ai, engagement });
    analyticsRoutes(api, ai);
    assistantRoutes(api, { ai, linkedIn });
  });

  return app;
}
