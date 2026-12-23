import type { Logger } from "@apex/config";
import { RuleError, toLocalTime } from "@apex/core";
import { aiBudget, type Db, type UserScope } from "@apex/db";
import type { AiUsageView, DesignSpec, TopicSuggestion } from "@apex/shared";
import type { z } from "zod";
import { AUDIO_RESERVE_USD_PER_BYTE, IMAGE_RESERVE_USD, MAX_PRICE, type Models } from "./models.ts";
import {
  carouselOutput,
  draftOutput,
  draftText,
  infographicOutput,
  providerSchema,
  readOutput,
  rewriteOutput,
  suggestionsOutput,
  topicsOutput,
} from "./output.ts";
import { asData, type ChatTask, collectMaterial, imagePrompt, PROMPT_VERSION, systemPrompt } from "./prompts.ts";
import { AiCallError, type AiProvider, type Usage } from "./provider.ts";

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
const CHAT: Record<ChatTask, { model: "writing" | "light"; maxTokens: number }> = {
  draft: { model: "writing", maxTokens: 6_000 },
  rewrite: { model: "writing", maxTokens: 4_000 },
  hooks: { model: "light", maxTokens: 2_000 },
  calls_to_action: { model: "light", maxTokens: 2_000 },
  topics: { model: "light", maxTokens: 3_000 },
  infographic: { model: "light", maxTokens: 3_000 },
  carousel: { model: "light", maxTokens: 3_000 },
};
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
  async function chat<T>(scope: UserScope, task: ChatTask, schema: z.ZodType<T>, data: object): Promise<T> {
    const { model: kind, maxTokens } = CHAT[task];
    const model = models[kind];
    const maxPrice = MAX_PRICE[kind];
    const system = systemPrompt(task);
    const user = asData(data);
    // Two characters per token is a careful guess for any language.
    const inputTokens = (system.length + user.length) / 2 + 1_000;
    const estimate = (inputTokens * maxPrice.prompt + maxTokens * maxPrice.completion) / 1_000_000;
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const request = { model, system, user, schemaName: task, schema: providerSchema(schema), maxTokens, maxPrice, signal };
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const { text } = await run(scope, task, model, estimate, () => provider.chat(request));
      const output = readOutput(schema, text);
      if (output) return output;
      logger.warn({ task, model, attempt }, "ai answer had the wrong shape");
    }
    throw new RuleError("unavailable", UNAVAILABLE);
  }

  return {
    usage: async (scope: UserScope): Promise<AiUsageView> => {
      const { userMicros } = await aiBudget.spentSince(db, scope.userId, dayStart());
      return { usedUsd: userMicros / 1_000_000, capUsd: caps.userUsd, live: provider.live };
    },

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
