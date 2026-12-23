import { z } from "zod";
import { AiCallError, type AiProvider, type ConversationMessage, type Usage } from "./provider.ts";

const BASE = "https://openrouter.ai/api/v1";
/** Only providers that do not store or train on our data. */
const PRIVACY = { data_collection: "deny" };

const usage = z
  .object({
    cost: z.number().nonnegative().nullish(),
    prompt_tokens: z.number().nullish(),
    completion_tokens: z.number().nullish(),
    input_tokens: z.number().nullish(),
    output_tokens: z.number().nullish(),
  })
  .nullish();
const chatAnswer = z.object({
  choices: z.array(z.object({ finish_reason: z.string().nullish(), message: z.object({ content: z.string().nullish() }) })).min(1),
  usage,
});
const toolCall = z.object({ id: z.string(), function: z.object({ name: z.string(), arguments: z.string() }) });
const converseAnswer = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish(), tool_calls: z.array(toolCall).nullish() }) })).min(1),
  usage,
});
const imageAnswer = z.object({ data: z.array(z.object({ b64_json: z.string().min(1) })).min(1), usage });
const transcript = z.object({ text: z.string(), usage });

function readUsage(value: z.infer<typeof usage>): Usage {
  return {
    costUsd: value?.cost ?? null,
    inputTokens: value?.prompt_tokens ?? value?.input_tokens ?? null,
    outputTokens: value?.completion_tokens ?? value?.output_tokens ?? null,
  };
}

function wireMessage(message: ConversationMessage): object {
  if (message.role === "tool") return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  if (message.role !== "assistant" || !message.toolCalls?.length) return { role: message.role, content: message.content };
  const calls = message.toolCalls.map(({ id, name, arguments: args }) => ({ id, type: "function", function: { name, arguments: args } }));
  return { role: "assistant", content: message.content, tool_calls: calls };
}

/** The only place in the project that talks to an AI service. */
export function openRouter(apiKey: string, fetcher: typeof fetch = fetch): AiProvider {
  async function call<T extends z.ZodType>(path: string, body: object, answer: T, signal: AbortSignal): Promise<z.infer<T>> {
    let response: Response;
    let data: unknown;
    try {
      response = await fetcher(BASE + path, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal,
      });
      data = await response.json().catch(() => null);
    } catch {
      throw new AiCallError(signal.aborted ? "The AI request timed out" : "The AI service could not be reached", true);
    }
    // Only the status is reported, because an error body can repeat parts of the prompt.
    if (!response.ok) throw new AiCallError(`The AI service answered with status ${response.status}`, false);
    const result = answer.safeParse(data);
    if (!result.success) throw new AiCallError("The AI service sent an unexpected answer", true);
    return result.data;
  }

  return {
    live: true,
    async chat({ model, system, user, image, schemaName, schema, maxTokens, maxPrice, signal }) {
      const url = image && `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`;
      const content = url ? [{ type: "text", text: user }, { type: "image_url", image_url: { url } }] : user;
      const body = {
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content },
        ],
        max_tokens: maxTokens,
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
        provider: { ...PRIVACY, require_parameters: true, max_price: maxPrice },
      };
      const data = await call("/chat/completions", body, chatAnswer, signal);
      return { text: data.choices[0]!.message.content ?? "", usage: readUsage(data.usage) };
    },
    async converse({ model, messages, tools, mayUseTools, maxTokens, maxPrice, signal }) {
      const body = {
        model,
        messages: messages.map(wireMessage),
        tools: tools.map((tool) => ({ type: "function", function: tool })),
        tool_choice: mayUseTools ? "auto" : "none",
        max_tokens: maxTokens,
        provider: { ...PRIVACY, require_parameters: true, max_price: maxPrice },
      };
      const data = await call("/chat/completions", body, converseAnswer, signal);
      const { content, tool_calls: calls } = data.choices[0]!.message;
      const toolCalls = (calls ?? []).map(({ id, function: fn }) => ({ id, name: fn.name, arguments: fn.arguments }));
      return { text: content ?? "", toolCalls, usage: readUsage(data.usage) };
    },
    async image({ model, prompt, signal }) {
      const body = { model, prompt, n: 1, aspect_ratio: "4:5", output_format: "png", provider: PRIVACY };
      const data = await call("/images", body, imageAnswer, signal);
      return { bytes: Buffer.from(data.data[0]!.b64_json, "base64"), usage: readUsage(data.usage) };
    },
    async transcribe({ model, audio, format, signal }) {
      const input = { data: Buffer.from(audio).toString("base64"), format };
      const data = await call("/audio/transcriptions", { model, input_audio: input, provider: PRIVACY }, transcript, signal);
      return { text: data.text, usage: readUsage(data.usage) };
    },
  };
}
