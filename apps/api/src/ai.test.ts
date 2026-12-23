import { AiCallError, type AiProvider, sampleAi } from "@apex/ai";
import { schema } from "@apex/db";
import { LinkError } from "@apex/integrations";
import type { PostView, SourceView } from "@apex/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { docxWith, pdfWith } from "../../../packages/integrations/src/test-files.ts";
import { startTestApp, type TestApp, TINY_PNG } from "./test-helpers.ts";

let t: TestApp;
type Client = Awaited<ReturnType<TestApp["signedInUser"]>>;
let a: Client;
let b: Client;
/** Runs while the AI is "thinking". */
let during = async () => {};
let image: Uint8Array = TINY_PNG;
/** Set to make the description of an image fail. */
let blind = false;

const sample = sampleAi(async () => image);
const provider: AiProvider = {
  ...sample,
  chat: async (request) => {
    await during();
    if (blind && request.image) throw new AiCallError("down", false);
    return sample.chat(request);
  },
};
const fetchPage = async (url: string) => {
  if (url.includes("internal")) throw new LinkError("blocked");
  const text = `<title>Bakery news</title><article><p>${"Bread is great. ".repeat(10)}</p><script>steal()</script></article>`;
  return { url, html: true, text };
};

beforeAll(async () => {
  t = await startTestApp({ provider, fetchPage, caps: { userUsd: 1000, appUsd: 1000 } });
  a = await t.signedInUser("a@example.com");
  b = await t.signedInUser("b@example.com");
}, 30_000);
afterAll(() => t.stop());
beforeEach(() => {
  during = async () => {};
  image = TINY_PNG;
  blind = false;
});

const draft = async (client: Client, variations = 1): Promise<PostView> => {
  const response = await client.post("/api/ai/draft", { idea: "Automation", variations });
  expect(response.statusCode).toBe(201);
  return response.json().post;
};
const reload = async (post: PostView): Promise<PostView> => (await a.get(`/api/posts/${post.id}`)).json().post;
const approve = (post: PostView, localTime = "2027-06-01T10:00") => a.post(`/api/posts/${post.id}/approve`, { contentHash: post.contentHash, localTime });

describe("AI writing", () => {
  it("creates a post that waits for approval and keeps every variation", async () => {
    const post = await draft(a, 3);
    expect(post).toMatchObject({ status: "pending_approval", origin: "ai", scheduledLocal: null });
    const { versions } = (await a.get(`/api/posts/${post.id}`)).json();
    expect(versions).toHaveLength(3);
    expect(versions[0].body).toBe(post.body);
  });

  it("cancels an approval when the AI rewrites the text", async () => {
    const approved = (await approve(await draft(a))).json().post as PostView;
    expect(approved.status).toBe("scheduled");
    const { post } = (await a.post(`/api/posts/${approved.id}/rewrite`, { revision: approved.revision, instruction: "Shorter" })).json();
    expect(post).toMatchObject({ status: "pending_approval", scheduledLocal: null });
    expect(post.body).not.toBe(approved.body);
  });

  it("does not overwrite an edit made while the AI was working", async () => {
    const post = await draft(a);
    during = async () => void (await a.put(`/api/posts/${post.id}`, { body: "My own edit", revision: post.revision }));
    expect((await a.post(`/api/posts/${post.id}/rewrite`, { revision: post.revision })).statusCode).toBe(409);
    expect((await reload(post)).body).toBe("My own edit");
  });

  it("suggests without changing the post", async () => {
    const post = await draft(a);
    const response = await a.post(`/api/posts/${post.id}/suggestions`, { kind: "hooks" });
    expect(response.json().suggestions.length).toBeGreaterThan(1);
    expect(await reload(post)).toEqual(post);
    expect((await a.post("/api/ai/topics")).json().topics.length).toBeGreaterThan(1);
  });

  it("warns about restricted topics", async () => {
    const empty = { biography: "", background: "", audience: "", idealCustomer: "", tone: "", writingStyle: "", guidelines: "", preferredWording: "", pillars: [], topics: [], coreMessages: [], callsToAction: [] };
    const client = await t.signedInUser("restricted@example.com");
    await client.put("/api/brand", { ...empty, restrictedTopics: ["automation", "politics"] });
    const post = await draft(client);
    expect((await client.get(`/api/posts/${post.id}`)).json().restricted).toEqual(["automation"]);
  });
});

describe("sources", () => {
  it("keeps the text of documents, recordings and links, without scripts", async () => {
    const files = [await pdfWith("Quarterly report"), docxWith("Client story"), Buffer.from("My notes")];
    const texts = [];
    for (const bytes of files) {
      const response = await a.upload("/api/sources/file", bytes, {}, "../../Report v1.pdf");
      expect(response.statusCode).toBe(201);
      texts.push(response.json().source.content);
    }
    expect(texts).toEqual(["Quarterly report", "Client story", "My notes"]);

    const link = (await a.post("/api/sources/link", { url: "https://example.com/news" })).json().source as SourceView;
    expect(link).toMatchObject({ type: "link", title: "Bakery news", url: "https://example.com/news" });
    expect(link.content).not.toContain("steal");

    const recording = Buffer.concat([Buffer.from("OggS\0\x02", "latin1"), Buffer.alloc(22), Buffer.from("OpusHead"), Buffer.alloc(60)]);
    expect((await a.upload("/api/sources/file", recording)).json().source).toMatchObject({ type: "voice" });
    expect(t.files.size).toBe(0);
  }, 20_000);

  it("refuses other files, large files and internal links", async () => {
    expect((await a.upload("/api/sources/file", TINY_PNG)).statusCode).toBe(422);
    expect((await a.upload("/api/sources/file", Buffer.from("%PDF-1.7 broken"))).statusCode).toBe(422);
    expect((await a.upload("/api/sources/file", Buffer.alloc(11 * 1024 * 1024, "a"))).statusCode).toBe(413);
    const blocked = await a.post("/api/sources/link", { url: "http://postgres.railway.internal/" });
    expect([blocked.statusCode, blocked.json().error]).toEqual([422, "We could not open this link."]);
  }, 20_000);
});

describe("media", () => {
  const design = async (kind: string) => {
    const post = await draft(a);
    const response = await a.post(`/api/posts/${post.id}/media/generate`, { kind, revision: post.revision });
    expect(response.statusCode).toBe(200);
    return response.json().post as PostView;
  };

  it("cancels the approval when the image changes, and deletes the old file", async () => {
    const post = await draft(a);
    const upload = await a.upload(`/api/posts/${post.id}/media/upload`, TINY_PNG, { revision: String(post.revision), altText: "A dot" });
    const withImage = upload.json().post as PostView;
    expect(withImage.media).toMatchObject({ kind: "image", origin: "upload", altText: "A dot" });
    expect(withImage.contentHash).not.toBe(post.contentHash);
    // The old fingerprint no longer counts.
    expect((await approve({ ...withImage, contentHash: post.contentHash })).statusCode).toBe(409);

    const approved = (await approve(withImage)).json().post as PostView;
    expect(approved.status).toBe("scheduled");
    const before = t.files.size;
    const replaced = await a.post(`/api/posts/${post.id}/media/generate`, { kind: "image", revision: approved.revision, prompt: "A bakery" });
    expect(replaced.json().post).toMatchObject({ status: "pending_approval", scheduledLocal: null, media: { origin: "ai" } });
    expect(t.files.size).toBe(before);

    const removed = await a.post(`/api/posts/${post.id}/media/remove`, { revision: replaced.json().post.revision });
    expect(removed.json().post.media).toBeNull();
    expect(t.files.size).toBe(before - 1);
  });

  it("describes a generated image instead of repeating the prompt, also when that fails", async () => {
    const post = await draft(a);
    const generate = async (revision: number) =>
      (await a.post(`/api/posts/${post.id}/media/generate`, { kind: "image", revision, prompt: "A bakery, 35mm, soft light" })).json().post as PostView;
    const described = await generate(post.revision);
    expect(described.media!.altText).toBe("Sample description: a plain light image.");
    // The image is already paid for, so it is kept, and the user can describe it.
    blind = true;
    expect((await generate(described.revision)).media).toMatchObject({ origin: "ai", altText: "" });
  });

  it("cancels the approval when the description of an image changes, and keeps the file", async () => {
    const post = await draft(a);
    const withImage = (await a.post(`/api/posts/${post.id}/media/generate`, { kind: "image", revision: post.revision })).json().post as PostView;
    const approved = (await approve(withImage)).json().post as PostView;
    expect(approved.status).toBe("scheduled");
    const save = (revision: number, altText: string) => a.put(`/api/posts/${post.id}/media/description`, { revision, altText });

    const same = (await save(approved.revision, approved.media!.altText)).json().post as PostView;
    expect(same.status).toBe("scheduled");
    const before = t.files.size;
    const changed = (await save(same.revision, " A baker holds a loaf. ")).json().post as PostView;
    expect(changed).toMatchObject({ status: "pending_approval", scheduledLocal: null, media: { origin: "ai", altText: "A baker holds a loaf." } });
    expect(changed.contentHash).not.toBe(approved.contentHash);
    expect((await approve({ ...changed, contentHash: approved.contentHash })).statusCode).toBe(409);
    expect(t.files.size).toBe(before);
    expect((await a.get(`/api/media/${changed.media!.id}/file`)).statusCode).toBe(200);

    expect((await save(approved.revision, "Old page")).statusCode).toBe(409);
    expect((await save(changed.revision, "x".repeat(301))).statusCode).toBe(400);
  });

  it("has no separate description for a post without an image", async () => {
    const post = await draft(a);
    const response = await a.put(`/api/posts/${post.id}/media/description`, { revision: post.revision, altText: "x" });
    expect(response.statusCode).toBe(409);
  });

  it("makes a carousel that the user can correct, view page by page and download", async () => {
    const post = await design("carousel");
    const media = post.media!;
    expect(media).toMatchObject({ mimeType: "application/pdf", pages: 5, spec: { kind: "carousel" } });
    const pdf = await a.get(`/api/media/${media.id}/file`);
    expect(pdf.headers).toMatchObject({ "content-type": "application/pdf", "content-disposition": `attachment; filename="carousel.pdf"`, "cache-control": "no-store" });
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
    expect((await a.get(`/api/media/${media.id}/pages/5`)).headers["content-type"]).toBe("image/png");
    for (const page of ["0", "6", "x"]) expect((await a.get(`/api/media/${media.id}/pages/${page}`)).statusCode).toBe(404);

    const spec = { ...media.spec!, title: "Corrected title" };
    const edited = await a.put(`/api/posts/${post.id}/media/design`, { revision: post.revision, spec });
    expect(edited.json().post.media).toMatchObject({ altText: "Corrected title", spec: { title: "Corrected title" } });
    expect((await a.get(`/api/media/${media.id}/file`)).statusCode).toBe(404);
  }, 30_000);

  it("keeps nothing when the post changed meanwhile, or when the answer is not an image", async () => {
    const post = await draft(a);
    const before = t.files.size;
    during = async () => void (await a.put(`/api/posts/${post.id}`, { body: "Edited", revision: post.revision }));
    expect((await a.post(`/api/posts/${post.id}/media/generate`, { kind: "infographic", revision: post.revision })).statusCode).toBe(409);
    image = Buffer.from("<svg onload='alert(1)'/>");
    const now = await reload(post);
    expect((await a.post(`/api/posts/${post.id}/media/generate`, { kind: "image", revision: now.revision })).statusCode).toBe(503);
    expect(t.files.size).toBe(before);
    expect((await reload(post)).media).toBeNull();
  }, 20_000);

  it("deletes the file together with its post", async () => {
    const post = await design("infographic");
    const before = t.files.size;
    expect((await a.delete(`/api/posts/${post.id}`)).statusCode).toBe(204);
    expect(t.files.size).toBe(before - 1);
    expect(await t.db.select().from(schema.mediaAsset).where(eq(schema.mediaAsset.id, post.media!.id))).toEqual([]);
  }, 20_000);
});

describe("isolation between users", () => {
  it("hides and protects another user's sources, posts and files", async () => {
    const { source } = (await a.post("/api/sources", { title: "Private to A", content: "Secret plan" })).json();
    const post = await draft(a);
    const upload = await a.upload(`/api/posts/${post.id}/media/upload`, TINY_PNG, { revision: String(post.revision) });
    const { media, revision } = upload.json().post as PostView;
    expect((await b.get("/api/sources")).json().sources).toEqual([]);

    const responses = await Promise.all([
      b.put(`/api/sources/${source.id}`, { title: "x", content: "x" }),
      b.delete(`/api/sources/${source.id}`),
      b.post("/api/ai/draft", { idea: "x", sourceIds: [source.id] }),
      b.post(`/api/posts/${post.id}/rewrite`, { revision }),
      b.post(`/api/posts/${post.id}/suggestions`, { kind: "hooks" }),
      b.post(`/api/posts/${post.id}/media/generate`, { kind: "infographic", revision }),
      b.put(`/api/posts/${post.id}/media/design`, { revision, spec: { kind: "infographic", title: "x", subtitle: "", points: Array(2).fill({ value: "", heading: "x", text: "" }) } }),
      b.put(`/api/posts/${post.id}/media/description`, { revision, altText: "x" }),
      b.post(`/api/posts/${post.id}/media/remove`, { revision }),
      b.upload(`/api/posts/${post.id}/media/upload`, TINY_PNG, { revision: String(revision) }),
      b.get(`/api/media/${media!.id}/file`),
      b.get(`/api/media/${media!.id}/pages/1`),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual(responses.map(() => 404));
    expect((await reload(post)).media).toEqual(media);
  });

  it("requires sign-in", async () => {
    const guest = t.browser();
    for (const url of ["/api/ai/usage", "/api/sources", `/api/media/${crypto.randomUUID()}/file`]) expect((await guest.get(url)).statusCode).toBe(401);
    for (const url of ["/api/ai/draft", "/api/ai/topics", "/api/sources/file", "/api/sources/link"]) expect((await guest.post(url)).statusCode).toBe(401);
  });

  it("limits how fast one user can send AI requests, without affecting others", async () => {
    const fast = await t.signedInUser("fast@example.com");
    const statuses = [];
    for (let i = 0; i < 17; i += 1) statuses.push((await fast.post("/api/ai/topics")).statusCode);
    expect(statuses.filter((status) => status === 200)).toHaveLength(15);
    expect(statuses.slice(15)).toEqual([429, 429]);
    expect((await (await t.signedInUser("calm@example.com")).post("/api/ai/topics")).statusCode).toBe(200);
  }, 20_000);
});
