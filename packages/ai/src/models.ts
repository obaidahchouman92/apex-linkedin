import type { Price } from "./provider.ts";

/** Default models. Each one can be changed with a variable. The reasons are in docs/AI_MODELS.md. */
export const DEFAULT_MODELS = {
  writing: "anthropic/claude-sonnet-5.6",
  light: "anthropic/claude-haiku-5.5",
  image: "black-forest-labs/flux-3-image-klein",
  transcription: "mistralai/voxtral-mini-transcribe-3-1",
};
export type Models = typeof DEFAULT_MODELS;

/** The most we accept to pay per million tokens. OpenRouter refuses a request above this, so a reservation is never too low. */
export const MAX_PRICE: Record<"writing" | "light", Price> = {
  writing: { prompt: 3, completion: 15 },
  light: { prompt: 1, completion: 5 },
};
/** Reserved for one image. The default model costs about $0.01. */
export const IMAGE_RESERVE_USD = 0.1;
/** Tokens reserved for one image that a model looks at. */
export const IMAGE_INPUT_TOKENS = 5_000;
/** Reserved per byte of audio: $0.0001 a second, at a low quality of 2,000 bytes a second. */
export const AUDIO_RESERVE_USD_PER_BYTE = 0.0001 / 2000;
