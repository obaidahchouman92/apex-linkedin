import type { Ai } from "@apex/ai";
import { analyticsView, RuleError } from "@apex/core";
import { analyticsQuery } from "@apex/shared";
import type { FastifyInstance } from "fastify";
import { parse } from "../errors.ts";
import { aiLimit } from "./ai.ts";

export function analyticsRoutes(app: FastifyInstance, ai: Ai) {
  app.get("/api/analytics", async (request) => analyticsView(request.requireUser().scope, parse(analyticsQuery, request.query).days));

  app.post("/api/analytics/recommendations", aiLimit, async (request) => {
    const { scope } = request.requireUser();
    const view = await analyticsView(scope, parse(analyticsQuery, request.query).days);
    if (view.best.length === 0) throw new RuleError("conflict", "There are no numbers for this period yet. They need at least one simulated post.");
    return { recommendations: await ai.recommendations(scope, view) };
  });
}
