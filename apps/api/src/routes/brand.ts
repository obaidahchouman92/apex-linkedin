import { PAGE_SIZE } from "@apex/db";
import { brandProfileInput, knowledgeInput, knowledgeQuery } from "@apex/shared";
import type { FastifyInstance } from "fastify";
import { HttpError, idParam, parse } from "../errors.ts";

export function brandRoutes(app: FastifyInstance) {
  app.get("/api/brand", async (request) => ({ profile: await request.requireUser().scope.brand.get() }));

  app.put("/api/brand", async (request) => {
    const { scope } = request.requireUser();
    const profile = parse(brandProfileInput, request.body);
    await scope.brand.save(profile);
    return { profile };
  });

  app.get("/api/knowledge", async (request) => {
    const { scope } = request.requireUser();
    const { rows, total } = await scope.knowledge.list(parse(knowledgeQuery, request.query));
    return { entries: rows, total, pageSize: PAGE_SIZE };
  });

  app.post("/api/knowledge", async (request, reply) => {
    const { scope } = request.requireUser();
    return reply.code(201).send({ id: await scope.knowledge.create(parse(knowledgeInput, request.body)) });
  });

  app.put("/api/knowledge/:id", async (request, reply) => {
    const { scope } = request.requireUser();
    const found = await scope.knowledge.update(idParam(request.params), parse(knowledgeInput, request.body));
    if (!found) throw new HttpError(404, "Not found.");
    return reply.code(204).send();
  });

  app.delete("/api/knowledge/:id", async (request, reply) => {
    const { scope } = request.requireUser();
    if (!(await scope.knowledge.remove(idParam(request.params)))) throw new HttpError(404, "Not found.");
    return reply.code(204).send();
  });
}
