import { createHash } from "node:crypto";
import type { Media } from "@apex/db";
import type { FileStorage } from "@apex/integrations";
import type { FastifyBaseLogger } from "fastify";

type NewMedia = Omit<Media, "id" | "userId" | "createdAt">;
type FileInput = Pick<NewMedia, "kind" | "origin" | "mimeType" | "altText" | "spec"> & { bytes: Uint8Array; previews?: Uint8Array[] };

const previewKey = (key: string, page: number) => `${key}-${page}`;

/** Which stored file shows one page. Only a carousel has separate previews. */
export const pageKey = (media: Media, page: number) => (media.kind === "carousel" ? previewKey(media.storageKey, page) : media.storageKey);

/** Saves a file under a random name and returns its record. */
export async function saveFiles(storage: FileStorage, { bytes, previews = [], ...values }: FileInput): Promise<NewMedia> {
  const storageKey = crypto.randomUUID();
  await storage.put(storageKey, bytes, values.mimeType);
  await Promise.all(previews.map((preview, index) => storage.put(previewKey(storageKey, index + 1), preview, "image/png")));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { ...values, storageKey, sha256, sizeBytes: bytes.byteLength, pages: Math.max(1, previews.length) };
}

type Files = Pick<Media, "kind" | "storageKey" | "pages">;

/** The database no longer refers to these files. A failure leaves an unused private file behind, so it is only logged. */
export async function removeFiles(storage: FileStorage, media: Files, log: Pick<FastifyBaseLogger, "warn">): Promise<void> {
  const previews = media.kind === "carousel" ? Array.from({ length: media.pages }, (_, i) => previewKey(media.storageKey, i + 1)) : [];
  const results = await Promise.allSettled([media.storageKey, ...previews].map((key) => storage.remove(key)));
  for (const result of results) if (result.status === "rejected") log.warn({ err: result.reason }, "could not delete a file");
}
