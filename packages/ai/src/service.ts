import type { Logger } from "@apex/config";
import { RuleError, toLocalTime } from "@apex/core";
import { aiBudget, type Db, type EngagementEntry, type UserScope } from "@apex/db";
import type { AiUsageView, AnalyticsView, DesignSpec, Recommendation, TopicSuggestion } from "@apex/shared";
import type { z } from "zod";
import { AUDIO_RESERVE_USD_PER_BYTE, IMAGE_INPUT_TOKENS, IMAGE_RESERVE_USD, MAX_PRICE, type Models } from "./models.ts";
import {
  carouselOutput,
  draftOutput,
  draftText,
  imageDescriptionOutput,
  infographicOutput,
  providerSchema,
  readOutput,
  recommendationsOutput,
  replyOutput,
  rewriteOutput,
  suggestionsOutput,
  topicsOutput,
} from "./output.ts";
import { ASSISTANT_PROMPT, asData, type ChatTask, collectMaterial, imagePrompt, PROMPT_VERSION, systemPrompt } from "./prompts.ts";
import { AiCallError, type AiProvider, type ConversationMessage, type ImageInput, type Usage } from "./provider.ts";
import { type AppFacts, runTool, TOOLS } from "./tools.ts";

export type AiDeps = {
  db: Db;
  provider: AiProvider;
  models: Models;
  caps: { userUsd: number; appUsd: number };
  logger: Logger;
  now?: () => Date;
};
export type Ai = ReturnType<typeof createAi>;

/** Shorter than the 110 seconds after which the web app gives up. */
const TIMEOUT_MS = 90_000;
/** Runs after an image was made, so both together must stay below those 110 seconds. */
const DESCRIBE_TIMEOUT_MS = 15_000;
const CHAT: Record<ChatTask, { model: "writing" | "light"; maxTokens: number }> = {
  draft: { model: "writing", maxTokens: 6_000 },
  rewrite: { model: "writing", maxTokens: 4_000 },
  hooks: { model: "light", maxTokens: 2_000 },
  calls_to_action: { model: "light", maxTokens: 2_000 },
  topics: { model: "light", maxTokens: 3_000 },
  infographic: { model: "light", maxTokens: 3_000 },
  carousel: { model: "light", maxTokens: 3_000 },
  reply_comment: { model: "writing", maxTokens: 1_500 },
  reply_external_post: { model: "writing", maxTokens: 1_500 },
  reply_connection: { model: "writing", maxTokens: 1_500 },
  reply_message: { model: "writing", maxTokens: 1_500 },
  recommendations: { model: "light", maxTokens: 3_000 },
  image_description: { model: "light", maxTokens: 1_000 },
};
/** How often the assistant may look something up before it has to answer. */
const TOOL_ROUNDS = 4;
const CALLS_PER_ROUND = 5;
const ASSISTANT_TOKENS = 2_000;
const TOOL_LIST = Object.entries(TOOLS).map(([name, { description, input }]) => ({ name, description, parameters: providerSchema(input) }));
const micros = (usd: number) => Math.ceil(usd * 1_000_000);
const UNAVAILABLE = "The AI service did not give a usable answer. Try again in a moment.";

export function createAi({ db, provider, models, caps, logger, now = () => new Date() }: AiDeps) {
  /** Days start at 00:00 UTC. */
  const dayStart = () => new Date(new Date(now()).setUTCHours(0, 0, 0, 0));

  async function limitMessage(scope: UserScope, reached: "user" | "app") {
    const timeZone = await scope.account.timeZone();
    const time = toLocalTime(new Date(dayStart().getTime() + 86_400_000), timeZone).slice(11);
    return reached === "user"
      ? `You've reached today's AI limit. It resets at ${time} (${timeZone}). You can still write, edit and schedule posts.`
      : `AI features have reached today's limit for the whole app. They reset at ${time} (${timeZone}). Everything else still works.`;
  }

  /** Every AI request goes through here: reserve the cost, call, then record what it really cost. */
  async function run<T extends { usage: Usage }>(
    scope: UserScope,
    task: string,
    model: string,
    estimateUsd: number,
    call: () => Promise<T>,
  ): Promise<T> {
    const entry = { userId: scope.userId, task, model, promptVersion: PROMPT_VERSION, costMicros: micros(estimateUsd) };
    const limits = { userMicros: micros(caps.userUsd), appMicros: micros(caps.appUsd) };
    const reserved = await aiBudget.reserve(db, entry, limits, dayStart());
    if ("reached" in reserved) throw new RuleError("limit", await limitMessage(scope, reserved.reached));
    try {
      const result = await call();
      const { costUsd, inputTokens, outputTokens } = result.usage;
      // Without a reported cost, the estimate stays.
      const cost = costUsd === null ? {} : { costMicros: micros(costUsd) };
      await aiBudget.settle(db, scope.userId, reserved.id, { status: "done", ...cost, inputTokens, outputTokens });
      return result;
    } catch (error) {
      if (!(error instanceof AiCallError)) throw error;
      logger.error({ err: error, task, model }, "ai request failed");
      const cost = error.mayHaveCost ? {} : { costMicros: 0 };
      await aiBudget.settle(db, scope.userId, reserved.id, { status: "failed", ...cost });
      throw new RuleError("unavailable", UNAVAILABLE);
    }
  }

  /** Asks for structured output and checks it. One more try is allowed when the answer has the wrong shape. */
  async function chat<T>(
    scope: UserScope,
    task: ChatTask,
    schema: z.ZodType<T>,
    data: object,
    { image, timeoutMs = TIMEOUT_MS }: { image?: ImageInput; timeoutMs?: number } = {},
  ): Promise<T> {
    const { model: kind, maxTokens } = CHAT[task];
    const model = models[kind];
    const maxPrice = MAX_PRICE[kind];
    const system = systemPrompt(task);
    const user = asData(data);
    // Two characters per token is a careful guess for any language.
    const inputTokens = (system.length + user.length) / 2 + 1_000 + (image ? IMAGE_INPUT_TOKENS : 0);
    const estimate = (inputTokens * maxPrice.prompt + maxTokens * maxPrice.completion) / 1_000_000;
    const signal = AbortSignal.timeout(timeoutMs);
    const request = { model, system, user, ...(image && { image }), schemaName: task, schema: providerSchema(schema), maxTokens, maxPrice, signal };
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const { text } = await run(scope, task, model, estimate, () => provider.chat(request));
      const output = readOutput(schema, text);
      if (output) return output;
      logger.warn({ task, model, attempt }, "ai answer had the wrong shape");
    }
    throw new RuleError("unavailable", UNAVAILABLE);
  }

  async function usageOf(scope: UserScope): Promise<AiUsageView> {
    const { userMicros } = await aiBudget.spentSince(db, scope.userId, dayStart());
    return { usedUsd: userMicros / 1_000_000, capUsd: caps.userUsd, live: provider.live };
  }

  return {
    usage: usageOf,

    async draft(scope: UserScope, input: { idea: string; sourceIds: string[]; variations: number }) {
      if (!input.idea && input.sourceIds.length === 0) throw new RuleError("invalid", "Add an idea or choose a source.");
      const { data, used } = await collectMaterial(scope, input.idea, { sourceIds: input.sourceIds });
      const request = { idea: input.idea || "Write about the most useful point in the sources.", variations: input.variations };
      const { variations } = await chat(scope, "draft", draftOutput, { request, ...data });
      return { texts: variations.slice(0, input.variations).map(draftText), used };
    },

    async rewrite(scope: UserScope, post: string, instruction: string): Promise<string> {
      const { data } = await collectMaterial(scope, post);
      return (await chat(scope, "rewrite", rewriteOutput, { request: { instruction }, post, ...data })).text;
    },

    async suggest(scope: UserScope, kind: "hooks" | "calls_to_action", post: string): Promise<string[]> {
      const { data } = await collectMaterial(scope, post);
      return (await chat(scope, kind, suggestionsOutput, { post, ...data })).suggestions;
    },

    async topics(scope: UserScope): Promise<TopicSuggestion[]> {
      const { data } = await collectMaterial(scope, "", { recentPosts: true });
      return (await chat(scope, "topics", topicsOutput, data)).topics;
    },

    /** Drafts an answer to a comment, post, connection or message. It is saved as pending approval. */
    async reply(scope: UserScope, { item, postBody }: EngagementEntry, instruction: string): Promise<string> {
      const { data } = await collectMaterial(scope, item.content);
      const incoming = { from: item.authorName, headline: item.authorHeadline, text: item.content };
      const input = { request: { instruction }, incoming, ...(postBody && { post: postBody }), ...data };
      return (await chat(scope, `reply_${item.kind}`, replyOutput, input)).text;
    },

    async recommendations(scope: UserScope, { days, published, totals, best, formats }: AnalyticsView): Promise<Recommendation[]> {
      const { brand } = (await collectMaterial(scope, "")).data;
      const metrics = { note: "Sample numbers for simulated posts only. Posts published on LinkedIn have no numbers.", days, published, totals, formats, best: best.map((post) => ({ ...post, body: post.body.slice(0, 400) })) };
      return (await chat(scope, "recommendations", recommendationsOutput, { metrics, brand })).recommendations;
    },

    /** Answers a question. The model may look things up first, but only through the tools and only for this user. */
    async ask(
      scope: UserScope,
      input: { question: string; history: { role: "user" | "assistant"; content: string }[] },
      app: Omit<AppFacts, "usage">,
    ): Promise<{ answer: string; sources: string[] }> {
      const time = now();
      const timeZone = await scope.account.timeZone();
      const context = { scope, now: time, facts: { ...app, usage: await usageOf(scope) } };
      const today = `${ASSISTANT_PROMPT}\n\nThe user's local date and time is ${toLocalTime(time, timeZone)} (${timeZone}).`;
      const messages: ConversationMessage[] = [{ role: "system", content: today }, ...input.history, { role: "user", content: input.question }];
      const sources = new Set<string>();
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const { light: model } = models;
      const { light: maxPrice } = MAX_PRICE;

      for (let round = 0; round <= TOOL_ROUNDS; round += 1) {
        const mayUseTools = round < TOOL_ROUNDS;
        const length = JSON.stringify(messages).length + JSON.stringify(TOOL_LIST).length;
        const estimate = ((length / 2 + 1_000) * maxPrice.prompt + ASSISTANT_TOKENS * maxPrice.completion) / 1_000_000;
        const request = { model, messages, tools: TOOL_LIST, mayUseTools, maxTokens: ASSISTANT_TOKENS, maxPrice, signal };
        const { text, toolCalls } = await run(scope, "assistant", model, estimate, () => provider.converse(request));
        if (toolCalls.length === 0 || !mayUseTools) {
          if (!text.trim()) break;
          return { answer: text.trim(), sources: [...sources] };
        }
        const calls = toolCalls.slice(0, CALLS_PER_ROUND);
        messages.push({ role: "assistant", content: text, toolCalls: calls });
        for (const call of calls) {
          const { result, label } = await runTool(call.name, call.arguments, context);
          if (label) sources.add(label);
          messages.push({ role: "tool", toolCallId: call.id, content: asData(result) });
        }
      }
      logger.warn({ task: "assistant", model }, "assistant gave no answer");
      throw new RuleError("unavailable", UNAVAILABLE);
    },

    async design(scope: UserScope, kind: DesignSpec["kind"], post: string): Promise<DesignSpec> {
      const brand = (await collectMaterial(scope, post)).data.brand;
      return kind === "infographic"
        ? { kind, ...(await chat(scope, kind, infographicOutput, { post, brand })) }
        : { kind, ...(await chat(scope, kind, carouselOutput, { post, brand })) };
    },

    async image(scope: UserScope, subject: string): Promise<Uint8Array> {
      const request = { model: models.image, prompt: imagePrompt(subject), signal: AbortSignal.timeout(TIMEOUT_MS) };
      return (await run(scope, "image", models.image, IMAGE_RESERVE_USD, () => provider.image(request))).bytes;
    },

    /** Says what a finished image shows. The model looks at the image itself, because it can differ from what was asked for. */
    async describeImage(scope: UserScope, image: ImageInput, post: string): Promise<string> {
      const options = { image, timeoutMs: DESCRIBE_TIMEOUT_MS };
      return (await chat(scope, "image_description", imageDescriptionOutput, { post: post.slice(0, 500) }, options)).text;
    },

    async transcribe(scope: UserScope, audio: Uint8Array, format: string): Promise<string> {
      const model = models.transcription;
      const request = { model, audio, format, signal: AbortSignal.timeout(TIMEOUT_MS) };
      const estimate = 0.001 + audio.byteLength * AUDIO_RESERVE_USD_PER_BYTE;
      const { text } = await run(scope, "transcription", model, estimate, () => provider.transcribe(request));
      if (!text.trim()) throw new RuleError("invalid", "We could not hear any speech in this recording.");
      return text.trim();
    },
  };
}
