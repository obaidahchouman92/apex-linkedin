import type { Ai } from "@apex/ai";
import { editablePost, RuleError, setImageDescription, setPostMedia } from "@apex/core";
import type { Post, UserScope } from "@apex/db";
import { detectUpload, type FileStorage, runHeavy } from "@apex/integrations";
import { ALT_TEXT_MAX_LENGTH, type DesignSpec, designInput, generateMediaInput, imageDescriptionInput, revisionInput } from "@apex/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError, idParam, parse } from "../errors.ts";
import { pageKey, removeFiles, saveFiles } from "../media-files.ts";
import { readUpload } from "../uploads.ts";
import { aiLimit } from "./ai.ts";
import { postView } from "./posts.ts";

export function mediaRoutes(app: FastifyInstance, { ai, storage }: { ai: Ai; storage: FileStorage }) {
  /** Stores the file, then puts it on the post. If the post changed meanwhile, the new file is deleted again. */
  async function attach(request: FastifyRequest, post: Post, file: Parameters<typeof saveFiles>[1] | null) {
    const { scope } = request.requireUser();
    const media = file && (await saveFiles(storage, file));
    try {
      const { post: saved, removed } = await setPostMedia(scope, post.id, post.revision, media);
      if (removed) await removeFiles(storage, removed, request.log);
      return { post: postView(saved, await scope.account.timeZone()) };
    } catch (error) {
      if (media) await removeFiles(storage, media, request.log);
      throw error;
    }
  }

  async function drawn(spec: DesignSpec, author: string) {
    const { pages, pdf } = await runHeavy({ type: "design", spec, author });
    const common = { kind: spec.kind, origin: "ai" as const, altText: spec.title, spec };
    return pdf
      ? { ...common, mimeType: "application/pdf", bytes: pdf, previews: pages }
      : { ...common, mimeType: "image/png", bytes: pages[0]! };
  }

  /** The image is already made and paid for, so it is kept without a description when this fails. The user can add one. */
  async function describe(scope: UserScope, image: { bytes: Uint8Array; mimeType: string }, post: Post): Promise<string> {
    try {
      return await ai.describeImage(scope, image, post.body);
    } catch (error) {
      if (error instanceof RuleError) return "";
      throw error;
    }
  }

  const editable = (scope: UserScope, request: FastifyRequest, revision: number) =>
    editablePost(scope, idParam(request.params), revision);

  app.post("/api/posts/:id/media/upload", aiLimit, async (request) => {
    const { scope } = request.requireUser();
    const { bytes, fields } = await readUpload(request);
    const post = await editable(scope, request, parse(revisionInput, { revision: Number(fields.revision) }).revision);
    const upload = await detectUpload(bytes);
    if (upload?.kind !== "image") throw new HttpError(422, "Use a PNG or JPEG image.");
    const altText = (fields.altText ?? "").trim().slice(0, ALT_TEXT_MAX_LENGTH);
    return attach(request, post, { kind: "image", origin: "upload", mimeType: upload.mimeType, altText, spec: null, bytes });
  });

  app.post("/api/posts/:id/media/generate", aiLimit, async (request) => {
    const { scope, user } = request.requireUser();
    const input = parse(generateMediaInput, request.body);
    const post = await editable(scope, request, input.revision);
    if (input.kind !== "image") return attach(request, post, await drawn(await ai.design(scope, input.kind, post.body), user.name));

    const subject = input.prompt || post.body;
    const bytes = await ai.image(scope, subject);
    // The answer comes from outside, so it is checked like an upload.
    const found = await detectUpload(bytes);
    if (found?.kind !== "image") throw new RuleError("unavailable", "The AI service did not return a usable image. Try again.");
    const { mimeType } = found;
    const altText = await describe(scope, { bytes, mimeType }, post);
    return attach(request, post, { kind: "image", origin: "ai", mimeType, altText, spec: null, bytes });
  });

  app.put("/api/posts/:id/media/description", async (request) => {
    const { scope } = request.requireUser();
    const { revision, altText } = parse(imageDescriptionInput, request.body);
    const post = await setImageDescription(scope, idParam(request.params), revision, altText);
    return { post: postView(post, await scope.account.timeZone()) };
  });

  /** Draws the infographic or carousel again with text that the user corrected. No AI is used. */
  app.put("/api/posts/:id/media/design", aiLimit, async (request) => {
    const { scope, user } = request.requireUser();
    const { revision, spec } = parse(designInput, request.body);
    const post = await editable(scope, request, revision);
    return attach(request, post, await drawn(spec, user.name));
  });

  app.post("/api/posts/:id/media/remove", async (request) => {
    const { scope } = request.requireUser();
    return attach(request, await editable(scope, request, parse(revisionInput, request.body).revision), null);
  });

  /** Files are private: this checks the owner on every request. */
  app.get("/api/media/:id/pages/:page", async (request, reply) => {
    const { scope } = request.requireUser();
    const media = await scope.media.get(idParam(request.params));
    const page = Number((request.params as { page: string }).page);
    if (!media || !Number.isInteger(page) || page < 1 || page > media.pages) throw new HttpError(404, "Not found.");
    const type = media.kind === "carousel" ? "image/png" : media.mimeType;
    return reply.type(type).send(Buffer.from(await storage.get(pageKey(media, page))));
  });

  app.get("/api/media/:id/file", async (request, reply) => {
    const { scope } = request.requireUser();
    const media = await scope.media.get(idParam(request.params));
    if (!media) throw new HttpError(404, "Not found.");
    const extension = { "application/pdf": "pdf", "image/jpeg": "jpg" }[media.mimeType] ?? "png";
    reply.header("content-disposition", `attachment; filename="${media.kind}.${extension}"`);
    return reply.type(media.mimeType).send(Buffer.from(await storage.get(media.storageKey)));
  });
}
