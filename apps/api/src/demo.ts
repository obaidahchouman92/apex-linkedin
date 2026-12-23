import { DEMO_EMAIL, hashPassword } from "@apex/auth";
import type { Logger } from "@apex/config";
import { approvePost, createPost, loadEngagement, postHash, publishDuePost, refreshMetrics, saveReply, submitPost, toLocalTime } from "@apex/core";
import { type Db, schema, type UserScope, userScope } from "@apex/db";
import { type FileStorage, mockEngagement, mockLinkedIn, mockMetrics } from "@apex/integrations";
import type { BrandProfile, KnowledgeInput } from "@apex/shared";
import { eq } from "drizzle-orm";
import { removeFiles } from "./media-files.ts";

const DAY = 86_400_000;

// Everything below is invented. It names no real person or company.
const BRAND: BrandProfile = {
  biography: "Alex Morgan runs a small consultancy that helps local businesses save time with simple automation. (Sample profile)",
  background: "Twelve years in operations and customer service. Now works with teams of 5 to 50 people.",
  audience: "Owners and managers of small businesses who are curious about AI but do not know where to start.",
  idealCustomer: "A service business that loses hours each week to emails, scheduling or copying data between tools.",
  tone: "Friendly, practical and honest.",
  writingStyle: "Short sentences. Start with a real situation, then give one clear idea.",
  guidelines: "One useful takeaway in every post. Never promise specific results.",
  preferredWording: 'Say "small businesses", not "SMEs".',
  pillars: ["Practical AI", "Saving time", "Lessons from projects"],
  topics: ["Where to start with AI", "Tasks worth automating first", "Keeping people in control"],
  coreMessages: ["Start small and fix one task at a time.", "AI should support people, not replace their judgement."],
  restrictedTopics: ["politics", "religion", "competitors"],
  callsToAction: ["What task would you automate first?", "Follow me for practical AI tips."],
};
const KNOWLEDGE: KnowledgeInput[] = [
  { type: "story", title: "The form nobody wanted to fill in", content: "A team copied customer details from emails into a spreadsheet every day. We automated only that step first. It was then easier to decide what to improve next." },
  { type: "opinion", title: "Start with the boring tasks", content: "Many businesses start with the most exciting AI idea. Start with a task that happens every day, follows clear rules and is easy to check." },
  { type: "case_study", title: "Fewer missed appointments at a dental practice", content: "The practice called every patient by hand. We added a reminder message and kept calls for people who did not answer. Reception staff got their mornings back." },
  { type: "achievement", title: "First workshop for shop owners", content: "Twenty shop owners each left with one task they could automate the same week." },
];
/** Posts from the past weeks, sent through the mock. */
const PUBLISHED: [daysAgo: number, text: string][] = [
  [26, "A dental practice I worked with called every patient by hand.\n\nNow a short reminder goes out first, and the team only calls people who do not answer.\n\nOne small change. Quieter mornings.\n\n#SmallBusiness #Automation"],
  [19, "Three questions to ask before you buy new software:\n\n1. Which task does it remove?\n2. Who checks the result?\n3. What happens when it is wrong?\n\n#SmallBusiness"],
  [12, "Start with the most boring task, not the most exciting idea.\n\nIt happens every day. It follows clear rules. Mistakes are easy to see.\n\nWhat task would you automate first?"],
  [5, "AI should prepare the work. A person should make the decision.\n\nThat is why every reply in our projects waits for a human before it goes out.\n\n#ResponsibleAI"],
];
const FAILED = "This sample post shows what happens when a publication fails. The tag tells the simulation to refuse it.\n\n#mock-fail";
const SCHEDULED: [inDays: number, text: string][] = [
  [2, "The best automation is the one your team stops noticing.\n\nWhat runs quietly in the background of your business?"],
  [6, "Before you paste customer details into an AI tool, check one thing: does the provider keep the data?\n\n#Privacy"],
];
const WAITING = "You do not need a technical team to start with AI.\n\nYou need one task, one person who knows it well, and one week to try.\n\nWhere would you start?";
const DRAFT = "Idea: what twenty shop owners taught me about automation in one afternoon.";

/**
 * Creates the shared demo account, or puts it back to its first state and signs out everyone who uses it.
 * It never touches an account without the demo flag.
 */
export async function resetDemo(deps: { db: Db; password: string; storage: FileStorage; log: Pick<Logger, "warn"> }, now = new Date()): Promise<void> {
  const password = await hashPassword(deps.password);

  // One transaction: visitors see the old account or the new one, and the worker never picks up a half-made post.
  const files = await deps.db.transaction(async (tx) => {
    const [old] = await tx.select().from(schema.user).where(eq(schema.user.email, DEMO_EMAIL)).for("update");
    if (old && !old.isDemo) throw new Error("The demo email address belongs to a normal account. Nothing was changed.");
    const id = old?.id ?? crypto.randomUUID();
    const { kind, storageKey, pages } = schema.mediaAsset;
    const stored = await tx.select({ kind, storageKey, pages }).from(schema.mediaAsset).where(eq(schema.mediaAsset.userId, id));
    const usage = await tx.select().from(schema.aiUsage).where(eq(schema.aiUsage.userId, id));

    // Deleting the user removes everything that belongs to it, also in tables that are added later.
    if (old) await tx.delete(schema.user).where(eq(schema.user.id, id));
    await tx.insert(schema.user).values({ id, name: "Alex Morgan (Demo)", email: DEMO_EMAIL, emailVerified: true, isDemo: true });
    await tx.insert(schema.account).values({ id: crypto.randomUUID(), userId: id, accountId: id, providerId: "credential", password });
    // A reset must not give the shared account a new AI budget.
    if (usage.length > 0) await tx.insert(schema.aiUsage).values(usage);

    await addSamples(tx, userScope(tx, id), now);
    return stored;
  });

  for (const file of files) await removeFiles(deps.storage, file, deps.log);
}

async function addSamples(db: Db, scope: UserScope, now: Date) {
  const at = (days: number) => new Date(now.getTime() + days * DAY);
  const pending = async (text: string) => {
    const draft = await createPost(scope, text);
    return submitPost(scope, draft.id, draft.revision);
  };
  const publish = async (text: string, time: Date) => {
    const post = await pending(text);
    await approvePost(scope, post.id, { contentHash: postHash(post), localTime: null }, time);
    await publishDuePost({ db, publishers: { mock: mockLinkedIn() }, now: () => time }, post.id);
  };

  await scope.brand.save(BRAND);
  for (const entry of KNOWLEDGE) await scope.knowledge.create(entry);
  await createPost(scope, DRAFT);
  await pending(WAITING);
  for (const [days, text] of SCHEDULED) {
    const post = await pending(text);
    const localTime = `${toLocalTime(at(days), await scope.account.timeZone()).slice(0, 10)}T09:00`;
    await approvePost(scope, post.id, { contentHash: postHash(post), localTime }, now);
  }
  for (const [days, text] of PUBLISHED) await publish(text, at(-days));
  await publish(FAILED, at(-1));

  await refreshMetrics({ db, metrics: mockMetrics() }, now);
  await loadEngagement(scope, mockEngagement(), now);
  const [comment] = (await scope.engagement.list({ kind: "comment", offset: 0 })).rows;
  await saveReply(scope, comment!.item.id, { body: "Thank you for the question. We started with one person and one task, so the size of the team mattered less than we expected.", revision: 0 });
}
