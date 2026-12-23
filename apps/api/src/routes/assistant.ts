import type { Ai } from "@apex/ai";
import { mayPublishForReal } from "@apex/core";
import { askInput } from "@apex/shared";
import type { FastifyInstance } from "fastify";
import { HttpError, idParam, parse } from "../errors.ts";
import { aiLimit } from "./ai.ts";
import type { LinkedInDeps } from "./linkedin.ts";

/** Enough for follow-up questions without paying for the whole conversation every time. */
const HISTORY = 10;

export function assistantRoutes(app: FastifyInstance, { ai, linkedIn }: { ai: Ai; linkedIn: LinkedInDeps }) {
  app.get("/api/assistant/conversations", async (request) => ({
    conversations: await request.requireUser().scope.assistant.conversations(),
  }));

  app.get("/api/assistant/conversations/:id", async (request) => {
    const { scope } = request.requireUser();
    const id = idParam(request.params);
    if (!(await scope.assistant.exists(id))) throw new HttpError(404, "This conversation does not exist.");
    return { messages: await scope.assistant.messages(id) };
  });

  app.delete("/api/assistant/conversations/:id", async (request, reply) => {
    if (!(await request.requireUser().scope.assistant.remove(idParam(request.params)))) {
      throw new HttpError(404, "This conversation does not exist.");
    }
    return reply.code(204).send();
  });

  /** The question and the answer are saved together, so a failed request leaves nothing behind. */
  app.post("/api/assistant/ask", aiLimit, async (request) => {
    const { scope, user } = request.requireUser();
    const { conversationId, question } = parse(askInput, request.body);
    if (conversationId && !(await scope.assistant.exists(conversationId))) {
      throw new HttpError(404, "This conversation does not exist.");
    }
    const earlier = conversationId ? await scope.assistant.recent(conversationId, HISTORY) : [];
    const { answer, sources } = await ai.ask(
      scope,
      { question, history: earlier.map(({ role, content }) => ({ role, content })) },
      {
        linkedInAvailable: linkedIn.connector !== undefined && !user.isDemo,
        realPublishing: mayPublishForReal(linkedIn.realPublishing, user),
      },
    );
    return scope.transaction(async (tx) => {
      const id = conversationId ?? (await tx.assistant.create(question.slice(0, 80)));
      const asked = await tx.assistant.add(id, { role: "user", content: question, sources: [] });
      const answered = await tx.assistant.add(id, { role: "assistant", content: answer, sources });
      return { conversationId: id, messages: [asked, answered] };
    });
  });
}
