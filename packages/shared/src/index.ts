import { z } from "zod";
import type { MediaView } from "./ai.ts";

export * from "./ai.ts";
export * from "./engagement.ts";
export * from "./theme.ts";

// Used by the web app and the API, so both always agree on names and limits.

export const POST_STATUSES = ["draft", "pending_approval", "scheduled", "published", "failed"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

const STATUS_LABELS: Record<PostStatus, string> = {
  draft: "Draft",
  pending_approval: "Pending Approval",
  scheduled: "Scheduled",
  published: "Published",
  failed: "Failed",
};

export type PostProvider = "mock" | "official";

/** A post that went through the mock must never look like a real LinkedIn post. */
export function statusLabel(status: PostStatus, provider: PostProvider): string {
  return status === "published" && provider === "mock" ? "Published (Mock)" : STATUS_LABELS[status];
}

const LATE_MS = 2 * 60_000;
/** An approved post whose time has come is on its way. The worker looks every 30 seconds, so minutes mean a problem. */
export function publishingState(status: PostStatus, scheduledAt: Date | null, now = new Date()): "now" | "late" | null {
  if (status !== "scheduled" || !scheduledAt || scheduledAt > now) return null;
  return now.getTime() - scheduledAt.getTime() > LATE_MS ? "late" : "now";
}

/** Null for simulated posts, and when LinkedIn did not return an ID. */
export function linkedInPostUrl(id: string | null): string | null {
  return id && /^urn:li:(share|ugcPost):\d+$/.test(id) ? `https://www.linkedin.com/feed/update/${id}/` : null;
}

/** Reasons a publication can fail, in words for the user. */
export const PUBLISH_ERRORS = {
  rate_limited: "LinkedIn asked us to wait before sending more.",
  unavailable: "LinkedIn could not be reached.",
  content_rejected: "LinkedIn did not accept this content.",
  not_allowed: "LinkedIn did not allow this app to publish the post.",
  connection_expired: "The LinkedIn connection has expired. Connect the account again.",
  account_changed: "This post was approved for another LinkedIn account. Choose the account again.",
  media_unavailable: "The attached file is not the one you approved. Attach it again.",
  timeout: "LinkedIn did not answer in time.",
  interrupted: "Publishing was interrupted before we got an answer.",
  official_disabled: "Real publishing is turned off for this account.",
  not_on_linkedin: "You confirmed that this post is not on LinkedIn.",
} as const;
export type PublishErrorCode = keyof typeof PUBLISH_ERRORS;
export type PublicationState = "pending" | "sending" | "published" | "failed" | "unknown" | "cancelled";

export const KNOWLEDGE_TYPES = {
  past_post: "Previous LinkedIn post",
  story: "Personal story",
  experience: "Experience",
  achievement: "Achievement",
  opinion: "Industry opinion",
  testimonial: "Testimonial",
  case_study: "Case study",
} as const;
export type KnowledgeType = keyof typeof KNOWLEDGE_TYPES;

/** LinkedIn's limit for the text of a post. */
export const POST_MAX_LENGTH = 3000;

const longText = z.string().trim().max(5000);
const list = z.array(z.string().trim().min(1).max(300)).max(30);

export const brandProfileInput = z.strictObject({
  biography: longText,
  background: longText,
  audience: longText,
  idealCustomer: longText,
  tone: longText,
  writingStyle: longText,
  guidelines: longText,
  preferredWording: longText,
  pillars: list,
  topics: list,
  coreMessages: list,
  restrictedTopics: list,
  callsToAction: list,
});
export type BrandProfile = z.infer<typeof brandProfileInput>;

export const knowledgeInput = z.strictObject({
  type: z.enum(Object.keys(KNOWLEDGE_TYPES) as [KnowledgeType, ...KnowledgeType[]]),
  title: z.string().trim().min(1, "Add a title.").max(200),
  content: z.string().trim().min(1, "Add some content.").max(20_000),
});
export type KnowledgeInput = z.infer<typeof knowledgeInput>;

const search = z.string().trim().max(200).optional();
const offset = z.coerce.number().int().min(0).max(100_000).default(0);

export const knowledgeQuery = z.object({ q: search, type: knowledgeInput.shape.type.optional(), offset });
export const postQuery = z.object({ q: search, status: z.enum(POST_STATUSES).optional(), offset });

const body = z.string().trim().min(1, "Write something first.").max(POST_MAX_LENGTH, `Use at most ${POST_MAX_LENGTH} characters.`);
/** The revision the user was looking at. A mismatch means the post changed somewhere else. */
const revision = z.number().int().min(1);

export const createPostInput = z.strictObject({ body });
export const updatePostInput = z.strictObject({ body, revision });
export const revisionInput = z.strictObject({ revision });

/** A date and time as the user reads it on their own clock, such as 2027-03-28T09:30. */
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time.");
export const scheduleInput = z.strictObject({ localTime });
export const approveInput = z.strictObject({
  /** Fingerprint of exactly what the user saw when they approved. */
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** Null means as soon as possible. */
  localTime: localTime.nullable(),
});
/** The user checked LinkedIn after an unknown outcome and says what they found. */
export const resolveInput = z.strictObject({ checkedLinkedIn: z.literal(true), onLinkedIn: z.boolean() });

/** The server looks up the account itself. A client can never name one. */
export const targetInput = z.strictObject({ revision, provider: z.enum(["mock", "official"]) });

export const calendarQuery = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });

export const timeZoneInput = z.strictObject({
  timeZone: z
    .string()
    .max(60)
    .regex(/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/, "Choose a time zone.")
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Choose a time zone."),
});

// --- What the API returns ---

export type PostView = {
  id: string;
  body: string;
  status: PostStatus;
  provider: PostProvider;
  statusLabel: string;
  /** Set while an approved post is on its way. "late" when it takes longer than it should. */
  publishing: "now" | "late" | null;
  origin: "manual" | "ai";
  revision: number;
  contentHash: string;
  /** In the user's time zone. Null when no time is set. */
  scheduledLocal: string | null;
  media: MediaView | null;
  rejectionReason: string | null;
  updatedAt: string;
};
export type PublicationView = {
  state: PublicationState;
  attempts: number;
  error: string | null;
  /** When we try again, on the user's clock. */
  nextAttemptLocal: string | null;
  /** Where the post is on LinkedIn. Null unless it was published for real. */
  url: string | null;
};
export type LinkedInView = {
  /** False for the demo account, and when this server has no LinkedIn app. */
  available: boolean;
  /** True when this user may publish for real. */
  publishing: boolean;
  connection: { name: string; expiresAt: string; status: "active" | "expiring" | "expired" } | null;
};
export type KnowledgeView = KnowledgeInput & { id: string; updatedAt: string };
export type PostVersionView = { id: string; body: string; origin: "manual" | "ai"; createdAt: string };

export const rejectInput = z.strictObject({ reason: z.string().trim().max(500).default("") });
