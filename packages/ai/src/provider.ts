/** What one AI service must be able to do. The app only knows this interface. */
export interface AiProvider {
  /** False for the sample provider on a laptop. */
  live: boolean;
  chat(request: ChatRequest): Promise<{ text: string; usage: Usage }>;
  image(request: ImageRequest): Promise<{ bytes: Uint8Array; usage: Usage }>;
  transcribe(request: TranscribeRequest): Promise<{ text: string; usage: Usage }>;
}

export type Usage = { costUsd: number | null; inputTokens: number | null; outputTokens: number | null };
/** US dollars per million tokens. */
export type Price = { prompt: number; completion: number };

export type ChatRequest = {
  model: string;
  system: string;
  user: string;
  schemaName: string;
  schema: object;
  maxTokens: number;
  /** The request is refused when the model costs more than this. */
  maxPrice: Price;
  signal: AbortSignal;
};
export type ImageRequest = { model: string; prompt: string; signal: AbortSignal };
export type TranscribeRequest = { model: string; audio: Uint8Array; format: string; signal: AbortSignal };

/** Never contains prompts, answers or keys. */
export class AiCallError extends Error {
  constructor(
    message: string,
    /** False only when we are sure that the request cost nothing. */
    readonly mayHaveCost: boolean,
  ) {
    super(message);
    this.name = "AiCallError";
  }
}
