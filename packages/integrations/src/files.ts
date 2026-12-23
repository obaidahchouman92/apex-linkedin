import { SOURCE_MAX_LENGTH } from "@apex/shared";
import { fileTypeFromBuffer } from "file-type";
import { runHeavy } from "./heavy.ts";

export type UploadKind =
  | { kind: "image"; mimeType: "image/png" | "image/jpeg" }
  | { kind: "audio"; format: string }
  | { kind: "pdf" | "docx" | "text" };

const AUDIO: Record<string, string> = { mp3: "mp3", wav: "wav", flac: "flac", m4a: "m4a", mp4: "m4a", webm: "webm", ogg: "ogg", oga: "ogg", opus: "ogg" };

/** Looks at the content itself. The name and type that the browser sends can be false. */
export async function detectUpload(bytes: Uint8Array): Promise<UploadKind | null> {
  const found = await fileTypeFromBuffer(bytes).catch(() => undefined);
  if (!found) return plainText(bytes) === null ? null : { kind: "text" };
  if (found.mime === "image/png" || found.mime === "image/jpeg") return { kind: "image", mimeType: found.mime };
  if (found.ext === "pdf" || found.ext === "docx") return { kind: found.ext };
  const format = AUDIO[found.ext];
  return format ? { kind: "audio", format } : null;
}

function plainText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

const MAX_UNPACKED_BYTES = 50 * 1024 * 1024;

/** A small DOCX can unpack to gigabytes. The ZIP directory lists the real sizes, so we add them up first. */
export function unpackedSize(zip: Uint8Array): number {
  const data = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  const entry = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let total = 0;
  for (let at = data.indexOf(entry); at !== -1 && at + 28 <= data.length; at = data.indexOf(entry, at + 4)) {
    total += data.readUInt32LE(at + 24);
  }
  return total;
}

/** Throws when the file is broken, too large or takes too long. */
export async function documentText(kind: "pdf" | "docx" | "text", bytes: Uint8Array): Promise<string> {
  if (kind === "docx" && unpackedSize(bytes) > MAX_UNPACKED_BYTES) throw new Error("The document is too large when unpacked");
  const text = kind === "text" ? plainText(bytes) : (await runHeavy({ type: kind, bytes })).text;
  return tidyText(text ?? "");
}

/** PostgreSQL cannot store NUL characters, and very long text is cut. */
export const tidyText = (text: string) => text.replaceAll("\0", "").replace(/\n{3,}/g, "\n\n").trim().slice(0, SOURCE_MAX_LENGTH);
