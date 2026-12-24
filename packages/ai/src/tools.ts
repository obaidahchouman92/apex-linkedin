import { analyticsView, connectionStatus, toLocalTime } from "@apex/core";
import type { Post, UserScope } from "@apex/db";
import {
  type AiUsageView,
  ENGAGEMENT_KINDS,
  ENGAGEMENT_STATUS_LABELS,
  type EngagementKind,
  engagementOf,
  KNOWLEDGE_TYPES,
  POST_STATUSES,
  PUBLISH_ERRORS,
  statusLabel,
} from "@apex/shared";
import { z } from "zod";
import { HELP, type HelpTopic } from "./help.ts";

/** Facts about this server that are safe to tell the user. */
export type AppFacts = { linkedInAvailable: boolean; realPublishing: boolean; usage: AiUsageView };
type Context = { scope: UserScope; facts: AppFacts; now: Date };
type Tool = {
  description: string;
  /** Shown to the user under the answer. */
  label: string;
  input: z.ZodObject;
  run: (input: never, context: Context) => Promise<object>;
};

/** Ties the input type of `run` to its schema. */
const tool = <S extends z.ZodObject>(
  label: string,
  description: string,
  input: S,
  run: (input: z.infer<S>, context: Context) => Promise<object>,
): Tool => ({ label, description, input, run: run as Tool["run"] });

const nothing = z.strictObject({});
const words = z.string().trim().max(200);
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

const summary = (post: Post, timeZone: string) => ({
  id: post.id,
  text: cut(post.body, 300),
  status: statusLabel(post.status, post.provider),
  time: post.scheduledAt && toLocalTime(post.scheduledAt, timeZone),
  format: post.media?.kind ?? "text",
});

/**
 * Everything the assistant can do. All tools only read, and all of them read through the scope of the
 * signed-in user. No tool takes a user ID, and none returns tokens, keys, email addresses or sessions.
 */
export const TOOLS: Record<string, Tool> = {
  get_brand_profile: tool("Brand profile", "The user's biography, audience, tone, pillars, topics, restricted topics and calls to action.", nothing, async (_, { scope }) => {
    const brand = await scope.brand.get();
    const filled = Object.entries(brand ?? {}).filter(([, value]) => value.length > 0);
    return filled.length ? Object.fromEntries(filled.map(([key, value]) => [key, typeof value === "string" ? cut(value, 1_500) : value])) : { note: "The brand profile is empty." };
  }),

  search_knowledge: tool("Knowledge base", "Searches the user's stories, achievements, opinions, testimonials, case studies and past posts. An empty query returns the newest entries.", z.strictObject({ query: words }), async ({ query }, { scope }) => {
    const { rows, total } = await scope.knowledge.list({ q: query, offset: 0 });
    return { total, entries: rows.slice(0, 8).map(({ type, title, content }) => ({ type: KNOWLEDGE_TYPES[type], title, content: cut(content, 600) })) };
  }),

  search_posts: tool("Posts", "Searches the user's posts of every status by text. Use one or two key words, and try other words before saying that nothing exists. An empty query returns the newest posts.", z.strictObject({ query: words, status: z.enum(["any", ...POST_STATUSES]) }), async ({ query, status }, { scope }) => {
    const { rows, total } = await scope.posts.list({ q: query, status: status === "any" ? undefined : status, offset: 0 });
    const timeZone = await scope.account.timeZone();
    return { total, posts: rows.slice(0, 10).map((post) => summary(post, timeZone)) };
  }),

  read_post: tool("Posts", "The full text of one post. Use an id from another tool.", z.strictObject({ postId: z.uuid() }), async ({ postId }, { scope }) => {
    const post = await scope.posts.get(postId);
    return post ? { ...summary(post, await scope.account.timeZone()), text: post.body } : { note: "This post does not exist." };
  }),

  get_schedule: tool("Calendar", "Posts scheduled for the next 60 days, and how many posts are drafts or wait for approval.", nothing, async (_, { scope, now }) => {
    const timeZone = await scope.account.timeZone();
    const posts = await scope.posts.between(now, new Date(now.getTime() + 60 * 86_400_000));
    const total = async (status: "draft" | "pending_approval") => (await scope.posts.list({ status, offset: 0 })).total;
    return {
      timeZone,
      scheduled: posts.filter((post) => post.status === "scheduled").slice(0, 30).map((post) => summary(post, timeZone)),
      drafts: await total("draft"),
      waitingForApproval: await total("pending_approval"),
    };
  }),

  get_failed_posts: tool("Publication status", "Posts whose publication failed, newest first, with the reason and what the user can do.", nothing, async (_, { scope }) => {
    const { rows, total } = await scope.posts.list({ status: "failed", offset: 0 });
    const timeZone = await scope.account.timeZone();
    const posts = [];
    for (const post of rows.slice(0, 5)) {
      const publication = await scope.publications.latest(post.id);
      posts.push({
        ...summary(post, timeZone),
        reason: publication?.errorCode ? PUBLISH_ERRORS[publication.errorCode] : "The reason was not recorded.",
        attempts: publication?.attemptCount ?? 0,
        nextStep: publication?.state === "unknown" ? "The post may be on LinkedIn. Check there first, then answer the question on the post's page." : "Fix the cause, then use the retry button on the post's page.",
      });
    }
    return { total, posts };
  }),

  get_analytics: tool("Analytics (Mock)", "Totals, best posts and results by format for the last 7, 30 or 90 days. Only the number of published posts is real. Posts published on LinkedIn have no statistics.", z.strictObject({ days: z.literal([7, 30, 90]) }), async ({ days }, { scope, now }) => {
    const view = await analyticsView(scope, days, now);
    const { published, totals, best, formats } = view;
    return {
      source: "MOCK: impressions, reactions, comments and shares are invented sample numbers for simulated posts, not LinkedIn data. Posts published on LinkedIn have no statistics and are not included. Say so in the answer.",
      days,
      published: { onLinkedIn: published.real, simulated: published.mock },
      totals: { ...totals, engagement: engagementOf(totals) },
      bestPosts: best.map(({ body, publishedLocal, ...metrics }) => ({ ...metrics, engagement: engagementOf(metrics), text: cut(body, 200), publishedOn: publishedLocal.slice(0, 10) })),
      formats,
    };
  }),

  get_engagement: tool("Engagement (Mock)", "The newest comments, messages, connections and posts by others, with the state of the user's answers.", nothing, async (_, { scope }) => {
    const { rows, total } = await scope.engagement.list({ offset: 0 });
    return {
      source: "MOCK: sample activity, except posts that the user pasted. Say so in the answer.",
      total,
      items: rows.slice(0, 15).map(({ item, draft }) => ({
        kind: ENGAGEMENT_KINDS[item.kind as EngagementKind].label,
        from: item.authorName,
        text: cut(item.content, 300),
        answer: draft ? ENGAGEMENT_STATUS_LABELS[draft.status] : "No answer yet",
      })),
    };
  }),

  get_integrations: tool("Integrations", "Whether LinkedIn is connected, whether real publishing is on, and today's AI use.", nothing, async (_, { scope, facts, now }) => {
    const connection = await scope.linkedIn.get();
    return {
      linkedIn: connection
        ? { status: connectionStatus(connection, now), connectedAs: connection.memberName, endsOn: connection.expiresAt.toISOString().slice(0, 10) }
        : { status: facts.linkedInAvailable ? "not connected" : "not available for this account" },
      realPublishing: facts.realPublishing ? "on, chosen for each post" : "off, posts are simulated",
      commentsMessagesAndStatistics: "Mock. LinkedIn does not open them to this app.",
      aiToday: { usedUsd: Number(facts.usage.usedUsd.toFixed(2)), limitUsd: facts.usage.capUsd },
    };
  }),

  get_help: tool("Help", "How to use this app and solve common problems.", z.strictObject({ topic: z.enum(Object.keys(HELP) as [HelpTopic, ...HelpTopic[]]) }), async ({ topic }) => ({ help: HELP[topic] })),
};

/** The model chooses a name and arguments. Anything that does not fit exactly is refused. */
export async function runTool(name: string, args: string, context: Context): Promise<{ result: object; label: string | null }> {
  const found = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!found) return { result: { error: "This tool does not exist." }, label: null };
  let data: unknown;
  try {
    data = JSON.parse(args || "{}");
  } catch {
    data = null;
  }
  const input = found.input.safeParse(data);
  if (!input.success) return { result: { error: "These arguments are not valid." }, label: null };
  return { result: await found.run(input.data as never, context), label: found.label };
}
