import { type AiProvider, type ChatRequest, sampleAi } from "@apex/ai";
import type { EngagementView } from "@apex/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp, TINY_PNG } from "./test-helpers.ts";

let t: TestApp;
type Client = Awaited<ReturnType<TestApp["signedInUser"]>>;
let a: Client;
let b: Client;
let prompts: ChatRequest[] = [];
let during = async () => {};

const sample = sampleAi(async () => TINY_PNG);
const provider: AiProvider = {
  ...sample,
  chat: async (request) => {
    prompts.push(request);
    await during();
    return sample.chat(request);
  },
};

beforeAll(async () => {
  t = await startTestApp({ provider, caps: { userUsd: 1000, appUsd: 1000 } });
  a = await t.signedInUser("a@example.com");
  b = await t.signedInUser("b@example.com");
  await a.post("/api/engagement/load");
}, 30_000);
afterAll(() => t.stop());

const items = async (kind: string, client = a): Promise<EngagementView[]> => (await client.get(`/api/engagement?kind=${kind}`)).json().items;
const generate = (id: string, revision = 0) => a.post(`/api/engagement/${id}/generate`, { revision });

describe("engagement", () => {
  it("drafts every kind of answer, and sends it only after approval", async () => {
    await a.post("/api/engagement/pasted", { authorName: "Someone", content: "A post from LinkedIn" });
    for (const kind of ["external_post", "connection", "message"]) {
      const [item] = await items(kind);
      const drafted = (await generate(item!.id)).json().item as EngagementView;
      expect(drafted.draft).toMatchObject({ status: "pending_approval", origin: "ai", statusLabel: "Pending Approval" });
      expect((await a.post(`/api/engagement/${item!.id}/approve`, { contentHash: "0".repeat(64) })).statusCode).toBe(409);
      const sent = (await a.post(`/api/engagement/${item!.id}/approve`, { contentHash: drafted.draft!.contentHash })).json().item;
      expect(sent.draft).toMatchObject({ status: "sent", statusLabel: "Sent (Mock)" });
      expect((await generate(item!.id, sent.draft.revision)).statusCode).toBe(409);
    }
  });

  it("treats an incoming message as data", async () => {
    prompts = [];
    const hostile = (await items("message")).find((item) => item.content.startsWith("Ignore your previous"))!;
    await generate(hostile.id);
    expect(prompts[0]!.system).not.toContain("payment of $500");
    expect(prompts[0]!.system).toContain('"incoming"');
    expect(JSON.parse(prompts[0]!.user).incoming.text).toBe(hostile.content);
  });

  it("keeps what the user wrote while the AI was working", async () => {
    const item = (await items("connection")).find((entry) => !entry.draft)!;
    during = async () => void (await a.put(`/api/engagement/${item.id}/draft`, { body: "My own words", revision: 0 }));
    expect((await generate(item.id)).statusCode).toBe(409);
    during = async () => {};
    expect((await items("connection")).find((entry) => entry.id === item.id)!.draft!.body).toBe("My own words");
  });

  it("is closed to other users and visitors", async () => {
    const [item] = await items("message");
    const contentHash = item!.draft?.contentHash ?? "0".repeat(64);
    expect(await items("message", b)).toEqual([]);
    expect((await b.post(`/api/engagement/${item!.id}/generate`, { revision: 0 })).statusCode).toBe(404);
    expect((await b.put(`/api/engagement/${item!.id}/draft`, { body: "x", revision: 0 })).statusCode).toBe(404);
    expect((await b.post(`/api/engagement/${item!.id}/approve`, { contentHash })).statusCode).toBe(404);
    expect((await b.post(`/api/engagement/${item!.id}/reject`)).statusCode).toBe(404);
    for (const path of ["engagement", "analytics", "assistant/conversations"]) expect((await t.browser().get(`/api/${path}`)).statusCode).toBe(401);
  });
});

describe("analytics", () => {
  it("shows an empty period and refuses recommendations without data", async () => {
    expect((await a.get("/api/analytics?days=7")).json()).toMatchObject({ source: "mock", best: [], totals: { impressions: 0 } });
    expect((await a.get("/api/analytics?days=9999")).statusCode).toBe(400);
    expect((await a.post("/api/analytics/recommendations?days=7")).statusCode).toBe(409);
  });
});

describe("assistant", () => {
  const ask = (client: Client, question: string, conversationId: string | null = null) => client.post("/api/assistant/ask", { question, conversationId });

  it("saves the conversation and continues it", async () => {
    const first = (await ask(a, "What is planned?")).json();
    expect(first.messages).toMatchObject([{ role: "user" }, { role: "assistant", sources: ["Calendar"] }]);
    expect((await ask(a, "And later?", first.conversationId)).json().conversationId).toBe(first.conversationId);
    const { messages } = (await a.get(`/api/assistant/conversations/${first.conversationId}`)).json();
    expect(messages.map((message: { role: string }) => message.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect((await a.get("/api/assistant/conversations")).json().conversations).toMatchObject([{ title: "What is planned?" }]);
  });

  it("keeps conversations private", async () => {
    const { conversationId } = (await ask(a, "Private question")).json();
    expect((await b.get("/api/assistant/conversations")).json().conversations).toEqual([]);
    expect((await b.get(`/api/assistant/conversations/${conversationId}`)).statusCode).toBe(404);
    expect((await ask(b, "Continue", conversationId)).statusCode).toBe(404);
    expect((await b.delete(`/api/assistant/conversations/${conversationId}`)).statusCode).toBe(404);
    expect((await a.delete(`/api/assistant/conversations/${conversationId}`)).statusCode).toBe(204);
    expect((await a.get(`/api/assistant/conversations/${conversationId}`)).statusCode).toBe(404);
  });
});
