import { z } from "zod";

// Comments, messages, analytics and the assistant.

/** What came in, and what we call the answer to it. */
export const ENGAGEMENT_KINDS = {
  comment: { label: "Comments on your posts", answer: "Reply" },
  external_post: { label: "Posts by others", answer: "Comment" },
  connection: { label: "New connections", answer: "Message" },
  message: { label: "Incoming messages", answer: "Response" },
} as const;
export type EngagementKind = keyof typeof ENGAGEMENT_KINDS;
const kinds = Object.keys(ENGAGEMENT_KINDS) as [EngagementKind, ...EngagementKind[]];

export type EngagementStatus = "pending_approval" | "sent";
export const REPLY_MAX_LENGTH = 1250;

/** Every answer goes to the mock, so the label always says so. */
export const ENGAGEMENT_STATUS_LABELS: Record<EngagementStatus, string> = {
  pending_approval: "Pending Approval",
  sent: "Sent (Mock)",
};

const body = z
  .string()
  .trim()
  .min(1, "Write something first.")
  .max(REPLY_MAX_LENGTH, `Use at most ${REPLY_MAX_LENGTH} characters.`);
/** The version the user was looking at. 0 means that there was no answer yet. */
const revision = z.number().int().min(0);

export const engagementQuery = z.object({
  kind: z.enum(kinds).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export const pastedPostInput = z.strictObject({
  authorName: z.string().trim().min(1, "Add the author's name.").max(200),
  content: z.string().trim().min(1, "Paste the text of the post.").max(5000),
});
export const replyInput = z.strictObject({ body, revision });
export const generateReplyInput = z.strictObject({ revision, instruction: z.string().trim().max(1000).default("") });
export const approveReplyInput = z.strictObject({ contentHash: z.string().regex(/^[0-9a-f]{64}$/) });

export type EngagementView = {
  id: string;
  kind: EngagementKind;
  /** "mock" is sample activity. "pasted" is text that the user copied in. */
  source: "mock" | "pasted";
  authorName: string;
  authorHeadline: string;
  content: string;
  receivedAt: string;
  /** The user's own post that a comment belongs to. */
  post: { id: string; body: string } | null;
  draft: {
    body: string;
    status: EngagementStatus;
    statusLabel: string;
    origin: "manual" | "ai";
    revision: number;
    contentHash: string;
    restricted: string[];
  } | null;
};

// --- Analytics ---

export const ANALYTICS_RANGES = [7, 30, 90] as const;
export const analyticsQuery = z.object({
  days: z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).default(30),
});
export type Metrics = { impressions: number; reactions: number; comments: number; shares: number };
export type PostFormat = "text" | MediaFormat;
type MediaFormat = "image" | "infographic" | "carousel";
export const engagementOf = ({ reactions, comments, shares }: Metrics) => reactions + comments + shares;

export type AnalyticsView = {
  days: number;
  timeZone: string;
  /** Where the numbers come from. There is no real source yet. */
  source: "mock";
  published: { real: number; mock: number };
  /** All numbers below cover simulated posts only. */
  totals: Metrics;
  /** One entry per day in the user's time zone, including days without activity. */
  daily: (Metrics & { day: string })[];
  best: (Metrics & { id: string; body: string; format: PostFormat; publishedLocal: string })[];
  formats: (Metrics & { format: PostFormat; posts: number })[];
};
export type Recommendation = { title: string; reason: string; action: string };

// --- Assistant ---

export const QUESTION_MAX_LENGTH = 2000;
export const askInput = z.strictObject({
  conversationId: z.uuid().nullable().default(null),
  question: z.string().trim().min(1, "Write a question first.").max(QUESTION_MAX_LENGTH),
});
export type AssistantMessageView = { id: string; role: "user" | "assistant"; content: string; sources: string[]; createdAt: string };
export type ConversationView = { id: string; title: string; updatedAt: string };
