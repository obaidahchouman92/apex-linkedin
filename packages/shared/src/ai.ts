import { z } from "zod";

// Inputs, limits and views for AI writing, sources and media.

export const SOURCE_TYPES = { text: "Note", voice: "Voice recording", document: "Document", link: "Web page" } as const;
export type SourceType = keyof typeof SOURCE_TYPES;
export type MediaKind = "image" | "infographic" | "carousel";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const SOURCE_MAX_LENGTH = 50_000;
export const MAX_SOURCES = 5;
export const ALT_TEXT_MAX_LENGTH = 300;

const text = (max: number) => z.string().trim().max(max);
const required = (max: number, message = "Fill in this field.") => text(max).min(1, message);

export const sourceInput = z.strictObject({
  title: required(200, "Add a title."),
  content: required(SOURCE_MAX_LENGTH, "Add some content."),
});
export const linkInput = z.strictObject({ url: required(2000, "Add a link.") });

export const draftInput = z.strictObject({
  idea: text(4000).default(""),
  sourceIds: z.array(z.uuid()).max(MAX_SOURCES).default([]),
  variations: z.number().int().min(1).max(3).default(1),
});
export const rewriteInput = z.strictObject({
  revision: z.number().int().min(1),
  /** Empty means: write it again in a different way. */
  instruction: text(1000).default(""),
});
export const suggestInput = z.strictObject({ kind: z.enum(["hooks", "calls_to_action"]) });

/** Limits keep the text readable inside our templates. */
export const infographicSpec = z.strictObject({
  kind: z.literal("infographic"),
  title: required(70),
  subtitle: text(110),
  points: z.array(z.strictObject({ value: text(12), heading: required(40), text: text(100) })).min(2).max(5),
});
export const carouselSpec = z.strictObject({
  kind: z.literal("carousel"),
  title: required(80),
  subtitle: text(140),
  slides: z.array(z.strictObject({ heading: required(70), text: text(260) })).min(2).max(8),
  closing: text(140),
});
export const designSpec = z.discriminatedUnion("kind", [infographicSpec, carouselSpec]);
export type InfographicSpec = z.infer<typeof infographicSpec>;
export type CarouselSpec = z.infer<typeof carouselSpec>;
export type DesignSpec = z.infer<typeof designSpec>;

const revision = z.number().int().min(1);
export const generateMediaInput = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("image"), revision, prompt: text(1000).default("") }),
  z.strictObject({ kind: z.literal("infographic"), revision }),
  z.strictObject({ kind: z.literal("carousel"), revision }),
]);
/** Empty is allowed: LinkedIn then gets no description. */
export const imageDescriptionInput = z.strictObject({ revision, altText: text(ALT_TEXT_MAX_LENGTH) });
export const designInput = z.strictObject({ revision, spec: designSpec });

/** Whole words only, so "war" does not match "software". */
export function findRestricted(body: string, topics: string[]): string[] {
  const words = (value: string) => ` ${value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const haystack = words(body);
  return topics.filter((topic) => words(topic).trim() && haystack.includes(words(topic)));
}

export type SourceView = { id: string; type: SourceType; title: string; url: string | null; content: string; createdAt: string };
export type MediaView = {
  id: string;
  kind: MediaKind;
  origin: "upload" | "ai";
  mimeType: string;
  altText: string;
  pages: number;
  spec: DesignSpec | null;
};
export type TopicSuggestion = { title: string; angle: string; why: string };
export type AiUsageView = { usedUsd: number; capUsd: number; live: boolean };
