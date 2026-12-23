import type { FastifyRequest } from "fastify";
import { HttpError } from "./errors.ts";

/** Reads the one file of an upload into memory. The size limit is set in app.ts. The file name is ignored on purpose. */
export async function readUpload(request: FastifyRequest): Promise<{ bytes: Buffer; fields: Record<string, string>; name: string }> {
  if (!request.isMultipart()) throw new HttpError(400, "Choose a file.");
  const file = await request.file();
  if (!file) throw new HttpError(400, "Choose a file.");
  const bytes = await file.toBuffer();
  if (bytes.byteLength === 0) throw new HttpError(422, "This file is empty.");
  const fields: Record<string, string> = {};
  for (const [name, part] of Object.entries(file.fields)) {
    if (part && !Array.isArray(part) && part.type === "field") fields[name] = String(part.value);
  }
  return { bytes, fields, name: file.filename };
}
