import type { Ai } from "@apex/ai";
import { createPost, editablePost, editPost } from "@apex/core";
import { draftInput, rewriteInput, suggestInput } from "@apex/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError, idParam, parse } from "../errors.ts";
import { postView } from "./posts.ts";

/** Shared by all routes that cost money, storage or a lot of work, and counted per user after sign-in. */
export const aiLimit = {
  config: {
    rateLimit: {
      max: 15,
      timeWindow: "1 minute",
      hook: "preHandler" as const,
      groupId: "ai",
      keyGenerator: (request: FastifyRequest) => request.requireUser().user.id,
    },
  },
};

export function aiRoutes(app: FastifyInstance, ai: Ai) {
  app.get("/api/ai/usage", async (request) => ai.usage(request.requireUser().scope));

  /** Creates one post that waits for approval. The other variations are saved as versions of it. */
  app.post("/api/ai/draft", aiLimit, async (request, reply) => {
    const { scope } = request.requireUser();
    const { texts, used } = await ai.draft(scope, parse(draftInput, request.body));
    const [first, ...others] = texts;
    const post = await createPost(scope, first!, "ai", others);
    return reply.code(201).send({ post: postView(post, await scope.account.timeZone()), variations: texts, used });
  });

  app.post("/api/ai/topics", aiLimit, async (request) => ({ topics: await ai.topics(request.requireUser().scope) }));

  app.post("/api/posts/:id/rewrite", aiLimit, async (request) => {
    const { scope } = request.requireUser();
    const { revision, instruction } = parse(rewriteInput, request.body);
    const post = await editablePost(scope, idParam(request.params), revision);
    const body = await ai.rewrite(scope, post.body, instruction);
    // Checks the revision again, because the user may have edited the post while the AI was working.
    const saved = await editPost(scope, post.id, { body, revision }, "ai");
    return { post: postView(saved, await scope.account.timeZone()) };
  });

  /** Changes nothing. The user picks a suggestion and saves the text. */
  app.post("/api/posts/:id/suggestions", aiLimit, async (request) => {
    const { scope } = request.requireUser();
    const post = await scope.posts.get(idParam(request.params));
    if (!post) throw new HttpError(404, "This post does not exist.");
    return { suggestions: await ai.suggest(scope, parse(suggestInput, request.body).kind, post.body) };
  });
}
