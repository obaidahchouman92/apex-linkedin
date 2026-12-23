import { ALT_TEXT_MAX_LENGTH, type CarouselSpec, carouselSpec, type InfographicSpec, infographicSpec, type Recommendation, type TopicSuggestion } from "@apex/shared";
import { z } from "zod";

// The shapes that model answers must have. Nothing from a model is used before it passes one of these.

const line = (max: number) => z.string().trim().min(1).max(max);

export const draftOutput = z.strictObject({
  variations: z
    .array(
      z.strictObject({
        hook: line(250),
        body: line(2300),
        callToAction: z.string().trim().max(250),
        hashtags: z.array(line(40)).max(5),
      }),
    )
    .min(1)
    .max(3),
});
export const rewriteOutput = z.strictObject({ text: line(3000) });
export const suggestionsOutput = z.strictObject({ suggestions: z.array(line(300)).min(1).max(6) });
export const topicsOutput: z.ZodType<{ topics: TopicSuggestion[] }> = z.strictObject({
  topics: z.array(z.strictObject({ title: line(150), angle: line(400), why: line(300) })).min(1).max(8),
});
export const imageDescriptionOutput = z.strictObject({ text: line(ALT_TEXT_MAX_LENGTH) });
export const replyOutput = z.strictObject({ text: line(1000) });
export const recommendationsOutput: z.ZodType<{ recommendations: Recommendation[] }> = z.strictObject({
  recommendations: z.array(z.strictObject({ title: line(120), reason: line(400), action: line(400) })).min(1).max(5),
});
export const infographicOutput: z.ZodType<Omit<InfographicSpec, "kind">> = infographicSpec.omit({ kind: true });
export const carouselOutput: z.ZodType<Omit<CarouselSpec, "kind">> = carouselSpec.omit({ kind: true });

type Draft = z.infer<typeof draftOutput>["variations"][number];

export function draftText({ hook, body, callToAction, hashtags }: Draft): string {
  const tags = hashtags.map((tag) => tag.replace(/[^\p{L}\p{N}_]/gu, "")).filter(Boolean);
  return [hook, body, callToAction, tags.map((tag) => `#${tag}`).join(" ")].filter(Boolean).join("\n\n");
}

/** Providers support only part of JSON Schema. Length limits become descriptions, and we check them ourselves. */
export function providerSchema(schema: z.ZodType): object {
  const convert = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(convert);
    if (typeof node !== "object" || node === null) return node;
    const { maxLength, minItems, maxItems, ...rest } = node as Record<string, unknown>;
    delete rest.$schema;
    delete rest.minLength;
    const limits = [
      maxLength !== undefined && `At most ${maxLength} characters.`,
      maxItems !== undefined && `Between ${minItems ?? 0} and ${maxItems} items.`,
    ].filter(Boolean);
    const converted = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, convert(value)]));
    return limits.length ? { ...converted, description: limits.join(" ") } : converted;
  };
  return convert(z.toJSONSchema(schema)) as object;
}

/** Returns null when the answer cannot be used. Text or lists that are only too long are shortened. */
export function readOutput<T>(schema: z.ZodType<T>, text: string): T | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  // A list is only checked after its items, so shortening can take more than one round.
  for (let round = 1; round <= 3; round += 1) {
    const result = schema.safeParse(data);
    if (result.success) return result.data;
    for (const issue of result.error.issues) {
      if (issue.code !== "too_big" || issue.path.length === 0) return null;
      shorten(data, issue.path, Number(issue.maximum));
    }
  }
  return null;
}

function shorten(data: unknown, path: PropertyKey[], max: number) {
  const parent = path.slice(0, -1).reduce<unknown>((node, key) => (node as Record<PropertyKey, unknown>)?.[key], data);
  const key = path.at(-1)!;
  const target = parent as Record<PropertyKey, unknown> | undefined;
  const value = target?.[key];
  if (Array.isArray(value)) target![key] = value.slice(0, max);
  if (typeof value === "string") {
    const cut = value.trim().slice(0, max - 1);
    target![key] = `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2)).trimEnd()}…`;
  }
}
