import type { Ai } from "@apex/ai";
import { addPastedPost, answerableItem, approveReply, discardReply, loadEngagement, replyHash, saveReply, sendReply } from "@apex/core";
import { type EngagementEntry, PAGE_SIZE, type UserScope } from "@apex/db";
import type { EngagementProvider } from "@apex/integrations";
import {
  approveReplyInput,
  ENGAGEMENT_STATUS_LABELS,
  type EngagementView,
  engagementQuery,
  findRestricted,
  generateReplyInput,
  pastedPostInput,
  replyInput,
} from "@apex/shared";
import type { FastifyInstance } from "fastify";
import { idParam, parse } from "../errors.ts";
import { aiLimit } from "./ai.ts";

function itemView({ item, draft, postBody }: EngagementEntry, restrictedTopics: string[]): EngagementView {
  const { id, kind, source, authorName, authorHeadline, content, receivedAt, postId } = item;
  return {
    id,
    kind,
    source,
    authorName,
    authorHeadline,
    content,
    receivedAt: receivedAt.toISOString(),
    post: postId && postBody !== null ? { id: postId, body: postBody } : null,
    draft: draft && {
      body: draft.body,
      status: draft.status,
      statusLabel: ENGAGEMENT_STATUS_LABELS[draft.status],
      origin: draft.origin,
      revision: draft.revision,
      contentHash: replyHash(item, draft),
      restricted: findRestricted(draft.body, restrictedTopics),
    },
  };
}

export function engagementRoutes(app: FastifyInstance, { ai, engagement }: { ai: Ai; engagement: EngagementProvider }) {
  const restrictedTopics = async (scope: UserScope) => (await scope.brand.get())?.restrictedTopics ?? [];
  const one = async (scope: UserScope, entry: EngagementEntry) => ({ item: itemView(entry, await restrictedTopics(scope)) });

  app.get("/api/engagement", async (request) => {
    const { scope } = request.requireUser();
    const { rows, total } = await scope.engagement.list(parse(engagementQuery, request.query));
    const topics = await restrictedTopics(scope);
    return { items: rows.map((entry) => itemView(entry, topics)), total, pageSize: PAGE_SIZE };
  });

  /** Loads sample activity. Loading again adds only what is new. */
  app.post("/api/engagement/load", async (request) => ({ added: await loadEngagement(request.requireUser().scope, engagement) }));

  app.post("/api/engagement/pasted", async (request, reply) => {
    await addPastedPost(request.requireUser().scope, parse(pastedPostInput, request.body));
    return reply.code(201).send({ added: 1 });
  });

  app.post("/api/engagement/:id/generate", aiLimit, async (request) => {
    const { scope } = request.requireUser();
    const id = idParam(request.params);
    const { revision, instruction } = parse(generateReplyInput, request.body);
    const body = await ai.reply(scope, await answerableItem(scope, id, revision), instruction);
    // Checks the revision again, because the user may have written something while the AI was working.
    return one(scope, await saveReply(scope, id, { body, revision }, "ai"));
  });

  app.put("/api/engagement/:id/draft", async (request) => {
    const { scope } = request.requireUser();
    return one(scope, await saveReply(scope, idParam(request.params), parse(replyInput, request.body)));
  });

  app.post("/api/engagement/:id/reject", async (request) => {
    const { scope } = request.requireUser();
    return one(scope, await discardReply(scope, idParam(request.params)));
  });

  /** The approval is saved first. Sending then checks it again on its own. */
  app.post("/api/engagement/:id/approve", async (request) => {
    const { scope } = request.requireUser();
    const id = idParam(request.params);
    await approveReply(scope, id, parse(approveReplyInput, request.body).contentHash);
    return one(scope, await sendReply(scope, engagement, id));
  });
}
