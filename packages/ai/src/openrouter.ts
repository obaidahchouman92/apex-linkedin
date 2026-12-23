import { z } from "zod";
import { AiCallError, type AiProvider, type Usage } from "./provider.ts";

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
const imageAnswer = z.object({ data: z.array(z.object({ b64_json: z.string().min(1) })).min(1), usage });
const transcript = z.object({ text: z.string(), usage });

function readUsage(value: z.infer<typeof usage>): Usage {
  return {
    costUsd: value?.cost ?? null,
    inputTokens: value?.prompt_tokens ?? value?.input_tokens ?? null,
    outputTokens: value?.completion_tokens ?? value?.output_tokens ?? null,
  };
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
    async chat({ model, system, user, schemaName, schema, maxTokens, maxPrice, signal }) {
      const body = {
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: maxTokens,
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
        provider: { ...PRIVACY, require_parameters: true, max_price: maxPrice },
      };
      const data = await call("/chat/completions", body, chatAnswer, signal);
      return { text: data.choices[0]!.message.content ?? "", usage: readUsage(data.usage) };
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
