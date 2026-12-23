import type { Logger } from "@apex/config";
import Fastify, { type FastifyBaseLogger, LogController } from "fastify";

export type AppDeps = {
  logger: Logger;
  /** Each check rejects when its service cannot be used. */
  checks: Record<string, () => Promise<void>>;
};

const CHECK_TIMEOUT_MS = 3_000;

function withTimeout(check: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Health check timed out")), CHECK_TIMEOUT_MS);
  });
  return Promise.race([check, timeout]).finally(() => clearTimeout(timer));
}

export function buildApp({ logger, checks }: AppDeps) {
  const app = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    bodyLimit: 1_048_576,
    logController: new LogController({ disableRequestLogging: true }),
  });

  // Users get a generic message. Details go to the redacted log.
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode ?? 500;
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

  return app;
}
