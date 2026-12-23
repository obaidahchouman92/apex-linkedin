import type { Ai } from "@apex/ai";
import { RuleError } from "@apex/core";
import type { Source } from "@apex/db";
import { detectUpload, documentText, LinkError, type PageFetcher, runHeavy, tidyText } from "@apex/integrations";
import { linkInput, sourceInput, type SourceView } from "@apex/shared";
import type { FastifyInstance } from "fastify";
import { HttpError, idParam, parse } from "../errors.ts";
import { readUpload } from "../uploads.ts";
import { aiLimit } from "./ai.ts";

const LINK_ERRORS = {
  // The same words for a blocked and an unreachable address, so nobody can use this to explore a private network.
  blocked: "We could not open this link.",
  unreachable: "We could not open this link.",
  too_large: "This page is too large.",
  not_text: "This link is not a web page with text.",
};

const view = ({ id, type, title, url, content, createdAt }: Source): SourceView => ({
  id, type, title, url, content, createdAt: createdAt.toISOString(),
});

export function sourceRoutes(app: FastifyInstance, { ai, fetchPage }: { ai: Ai; fetchPage: PageFetcher }) {
  app.get("/api/sources", async (request) => ({ sources: (await request.requireUser().scope.sources.list()).map(view) }));

  app.post("/api/sources", async (request, reply) => {
    const { scope } = request.requireUser();
    const source = await scope.sources.create({ type: "text", ...parse(sourceInput, request.body) });
    return reply.code(201).send({ source: view(source) });
  });

  app.post("/api/sources/link", aiLimit, async (request, reply) => {
    const { scope } = request.requireUser();
    const link = parse(linkInput, request.body).url;
    const page = await fetchPage(link).catch((error: unknown) => {
      if (error instanceof LinkError) throw new RuleError("invalid", LINK_ERRORS[error.reason]);
      throw error;
    });
    const found = page.html
      ? await runHeavy({ type: "html", text: page.text }).catch((error: unknown) => {
          request.log.warn({ err: error }, "could not read a page");
          throw new RuleError("invalid", "We could not read this page.");
        })
      : { title: "", text: page.text };
    const content = tidyText(found.text);
    if (content.length < 50) throw new RuleError("invalid", "We found almost no text on this page. Copy the text into a note instead.");
    const title = (tidyText(found.title) || new URL(page.url).hostname).slice(0, 200);
    const source = await scope.sources.create({ type: "link", title, url: page.url, content });
    return reply.code(201).send({ source: view(source) });
  });

  /** A document or a recording. Only its text is kept. */
  app.post("/api/sources/file", aiLimit, async (request, reply) => {
    const { scope } = request.requireUser();
    const { bytes, name } = await readUpload(request);
    const upload = await detectUpload(bytes);
    if (!upload || upload.kind === "image") throw new HttpError(422, "Use a PDF, DOCX, TXT, MD or audio file.");
    let content: string;
    if (upload.kind === "audio") {
      content = tidyText(await ai.transcribe(scope, bytes, upload.format));
    } else {
      content = await documentText(upload.kind, bytes).catch((error: unknown) => {
        request.log.warn({ err: error, kind: upload.kind }, "could not read a document");
        throw new RuleError("invalid", "We could not read this document. It may be damaged, protected or too large.");
      });
      if (!content) throw new RuleError("invalid", "We found no text in this document. Scanned pages are not supported.");
    }
    const audio = upload.kind === "audio";
    const title = tidyText(name.replace(/\.\w{1,5}$/, "")).slice(0, 200) || (audio ? "Recording" : "Document");
    const source = await scope.sources.create({ type: audio ? "voice" : "document", title, content });
    return reply.code(201).send({ source: view(source) });
  });

  app.put("/api/sources/:id", async (request) => {
    const { scope } = request.requireUser();
    const source = await scope.sources.update(idParam(request.params), parse(sourceInput, request.body));
    if (!source) throw new HttpError(404, "Not found.");
    return { source: view(source) };
  });

  app.delete("/api/sources/:id", async (request, reply) => {
    const { scope } = request.requireUser();
    if (!(await scope.sources.remove(idParam(request.params)))) throw new HttpError(404, "Not found.");
    return reply.code(204).send();
  });
}
