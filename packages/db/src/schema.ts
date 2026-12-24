import { type SQL, sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { DesignSpec, EngagementKind, EngagementStatus, KnowledgeType, MediaKind, PostProvider, PostStatus, PublicationState, PublishErrorCode, SourceType } from "@apex/shared";

export type ApprovalItem = "post" | "engagement";
export type AlertKind = "publication_failed" | "publication_unknown" | "worker_stopped" | "worker_recovered";

const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time("created_at").notNull().defaultNow();
const updatedAt = () => time("updated_at").notNull().defaultNow();

// --- Accounts and sessions. Better Auth reads and writes these tables. ---

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  isDemo: boolean("is_demo").notNull().default(false),
  timeZone: text("time_zone").notNull().default("UTC"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    token: text("token").notNull().unique(),
    expiresAt: time("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    userId: userId(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    /** Argon2id hash. */
    password: text("password"),
    // Better Auth expects these columns. We do not use social sign-in, so they stay empty.
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: time("access_token_expires_at"),
    refreshTokenExpiresAt: time("refresh_token_expires_at"),
    scope: text("scope"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

/** Short-lived tokens. The identifier holds a hash, never the token itself. */
export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: time("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const twoFactor = pgTable("two_factor", {
  id: text("id").primaryKey(),
  userId: userId().unique(),
  /** Encrypted by Better Auth. */
  secret: text("secret").notNull(),
  /** JSON list of keyed hashes. A used code is removed. */
  backupCodes: text("backup_codes").notNull(),
  verified: boolean("verified").notNull().default(false),
  failedVerificationCount: integer("failed_verification_count").notNull().default(0),
  lockedUntil: time("locked_until"),
});

/** One row per accepted authenticator code, so the same code cannot be used twice. */
export const totpUsedStep = pgTable(
  "totp_used_step",
  { userId: userId(), step: integer("step").notNull() },
  (t) => [primaryKey({ columns: [t.userId, t.step] })],
);

// --- Brand and knowledge ---

const textList = (name: string) => text(name).array().notNull().default(sql`'{}'::text[]`);
const emptyText = (name: string) => text(name).notNull().default("");
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const brandProfile = pgTable("brand_profile", {
  userId: userId().primaryKey(),
  biography: emptyText("biography"),
  background: emptyText("background"),
  audience: emptyText("audience"),
  idealCustomer: emptyText("ideal_customer"),
  tone: emptyText("tone"),
  writingStyle: emptyText("writing_style"),
  guidelines: emptyText("guidelines"),
  preferredWording: emptyText("preferred_wording"),
  pillars: textList("pillars"),
  topics: textList("topics"),
  coreMessages: textList("core_messages"),
  restrictedTopics: textList("restricted_topics"),
  callsToAction: textList("calls_to_action"),
  updatedAt: updatedAt(),
});

export const knowledgeEntry = pgTable(
  "knowledge_entry",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    type: text("type").$type<KnowledgeType>().notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    /** PostgreSQL keeps this search index up to date by itself. */
    search: tsvector("search").generatedAlwaysAs(
      (): SQL => sql`to_tsvector('english', ${knowledgeEntry.title} || ' ' || ${knowledgeEntry.content})`,
    ),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("knowledge_entry_user_idx").on(t.userId, t.updatedAt),
    index("knowledge_entry_search_idx").using("gin", t.search),
  ],
);

// --- Posts and approval ---

export const post = pgTable(
  "post",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    body: text("body").notNull(),
    status: text("status").$type<PostStatus>().notNull().default("draft"),
    origin: text("origin").$type<"manual" | "ai">().notNull().default("manual"),
    /** Where the post goes. Part of what the user approves. */
    provider: text("provider").$type<PostProvider>().notNull().default("mock"),
    targetAccount: text("target_account").notNull().default("mock"),
    /** Goes up with every change, so an old browser tab cannot overwrite newer text. */
    revision: integer("revision").notNull().default(1),
    scheduledAt: time("scheduled_at"),
    rejectionReason: text("rejection_reason"),
    search: tsvector("search").generatedAlwaysAs((): SQL => sql`to_tsvector('english', ${post.body})`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Lets child tables prove that they belong to the same user as the post.
    unique("post_owner_key").on(t.userId, t.id),
    index("post_user_idx").on(t.userId, t.updatedAt),
    index("post_due_idx").on(t.status, t.scheduledAt),
    index("post_search_idx").using("gin", t.search),
    check("post_status_check", sql`${t.status} in ('draft', 'pending_approval', 'scheduled', 'published', 'failed')`),
    check("post_scheduled_check", sql`${t.status} <> 'scheduled' or ${t.scheduledAt} is not null`),
  ],
);

export const postVersion = pgTable(
  "post_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    postId: uuid("post_id").notNull(),
    body: text("body").notNull(),
    origin: text("origin").$type<"manual" | "ai">().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.postId], foreignColumns: [post.userId, post.id] }).onDelete("cascade"),
    index("post_version_post_idx").on(t.userId, t.postId, t.createdAt),
  ],
);

/** A human approved exactly this content. The user in user_id is the approver. */
export const approval = pgTable(
  "approval",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    itemType: text("item_type").$type<ApprovalItem>().notNull(),
    itemId: uuid("item_id").notNull(),
    contentHash: text("content_hash").notNull(),
    approvedAt: time("approved_at").notNull().defaultNow(),
    revokedAt: time("revoked_at"),
  },
  (t) => [
    unique("approval_owner_key").on(t.userId, t.id),
    // At most one valid approval per item.
    uniqueIndex("approval_active_key").on(t.userId, t.itemType, t.itemId).where(sql`${t.revokedAt} is null`),
  ],
);

// --- Sources and media ---

/** Text that the AI may use. We keep only the text of a recording or document, not the original file. */
export const source = pgTable(
  "source",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    type: text("type").$type<SourceType>().notNull(),
    title: text("title").notNull(),
    url: text("url"),
    content: text("content").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("source_user_idx").on(t.userId, t.createdAt)],
);

/** Never changed after it is created. A new version is a new row, so an approval always refers to one exact file. */
export const mediaAsset = pgTable(
  "media_asset",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    kind: text("kind").$type<MediaKind>().notNull(),
    origin: text("origin").$type<"upload" | "ai">().notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    /** A name we made up. Never contains the name of the uploaded file. */
    storageKey: text("storage_key").notNull().unique(),
    altText: text("alt_text").notNull().default(""),
    pages: integer("pages").notNull().default(1),
    /** The text of an infographic or carousel, so the user can edit it. */
    spec: jsonb("spec").$type<DesignSpec>(),
    createdAt: createdAt(),
  },
  (t) => [unique("media_asset_owner_key").on(t.userId, t.id)],
);

/** A post has at most one image or document. */
export const postMedia = pgTable(
  "post_media",
  {
    postId: uuid("post_id").primaryKey(),
    userId: userId(),
    mediaId: uuid("media_id").notNull().unique(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.postId], foreignColumns: [post.userId, post.id] }).onDelete("cascade"),
    foreignKey({ columns: [t.userId, t.mediaId], foreignColumns: [mediaAsset.userId, mediaAsset.id] }).onDelete("cascade"),
  ],
);

/** One row per AI request. The estimated cost is reserved first and corrected afterwards. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    task: text("task").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    status: text("status").$type<"reserved" | "done" | "failed">().notNull(),
    /** Millionths of a US dollar. Whole numbers add up exactly. */
    costMicros: integer("cost_micros").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    createdAt: createdAt(),
  },
  (t) => [
    index("ai_usage_day_idx").on(t.createdAt, t.userId),
    check("ai_usage_cost_check", sql`${t.costMicros} >= 0`),
  ],
);

// --- Publishing ---

/**
 * The LinkedIn account of one user. The token is encrypted, and the key is not in the database.
 * The migration also adds triggers: a demo account can have no connection and no official post or publication.
 */
export const linkedinConnection = pgTable("linkedin_connection", {
  /** New for every connection, so a late answer about an old token cannot affect a new one. */
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId().unique(),
  memberId: text("member_id").notNull(),
  memberName: text("member_name").notNull(),
  scopes: text("scopes").notNull(),
  tokenCiphertext: text("token_ciphertext").notNull(),
  tokenNonce: text("token_nonce").notNull(),
  tokenKeyVersion: integer("token_key_version").notNull(),
  expiresAt: time("expires_at").notNull(),
  /** LinkedIn refused the token, so the user must connect again. */
  invalid: boolean("invalid").notNull().default(false),
  connectedAt: time("connected_at").notNull().defaultNow(),
});

/** A LinkedIn sign-in that has started. Used once, by the same session. Holds a hash, never the value itself. */
export const oauthState = pgTable(
  "oauth_state",
  {
    stateHash: text("state_hash").primaryKey(),
    userId: userId(),
    sessionId: text("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    expiresAt: time("expires_at").notNull(),
  },
  (t) => [index("oauth_state_session_idx").on(t.sessionId)],
);

/** The sending of one approved post. */
export const publication = pgTable(
  "publication",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    postId: uuid("post_id").notNull(),
    /** Unique, so one approval can never lead to two publications. */
    approvalId: uuid("approval_id").notNull().unique(),
    contentHash: text("content_hash").notNull(),
    provider: text("provider").$type<PostProvider>().notNull(),
    targetAccount: text("target_account").notNull(),
    state: text("state").$type<PublicationState>().notNull(),
    /** All attempts so far. */
    attemptCount: integer("attempt_count").notNull().default(0),
    /** Automatic attempts since the user last asked us to try. */
    tries: integer("tries").notNull().default(0),
    nextAttemptAt: time("next_attempt_at"),
    sendingSince: time("sending_since"),
    errorCode: text("error_code").$type<PublishErrorCode>(),
    /** The post ID that LinkedIn or the mock returned. */
    externalId: text("external_id"),
    publishedAt: time("published_at"),
    /** When the user confirmed what they saw on LinkedIn after an unknown outcome. */
    checkedByUserAt: time("checked_by_user_at"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("publication_owner_key").on(t.userId, t.id),
    foreignKey({ columns: [t.userId, t.postId], foreignColumns: [post.userId, post.id] }).onDelete("cascade"),
    foreignKey({ columns: [t.userId, t.approvalId], foreignColumns: [approval.userId, approval.id] }).onDelete("cascade"),
    index("publication_post_idx").on(t.postId, t.createdAt),
    index("publication_state_idx").on(t.state, t.sendingSince),
    check(
      "publication_state_check",
      sql`${t.state} in ('pending', 'sending', 'published', 'failed', 'unknown', 'cancelled')`,
    ),
  ],
);

/** Written before each call to LinkedIn, so a crash always leaves a trace. */
export const publicationAttempt = pgTable(
  "publication_attempt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    publicationId: uuid("publication_id").notNull(),
    number: integer("number").notNull(),
    outcome: text("outcome").$type<"started" | "published" | "retry" | "rejected" | "unknown">().notNull(),
    errorCode: text("error_code").$type<PublishErrorCode>(),
    startedAt: time("started_at").notNull().defaultNow(),
    finishedAt: time("finished_at"),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.publicationId], foreignColumns: [publication.userId, publication.id] }).onDelete(
      "cascade",
    ),
    unique("publication_attempt_number_key").on(t.publicationId, t.number),
  ],
);

// --- Engagement ---

/** A comment, post, connection or message that the user can answer. Never changed after it arrives. */
export const engagementItem = pgTable(
  "engagement_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    kind: text("kind").$type<EngagementKind>().notNull(),
    source: text("source").$type<"mock" | "pasted">().notNull(),
    /** The ID at the source, so loading twice never creates a second copy. */
    externalId: text("external_id").notNull(),
    postId: uuid("post_id"),
    authorName: text("author_name").notNull(),
    authorHeadline: text("author_headline").notNull().default(""),
    content: text("content").notNull(),
    receivedAt: time("received_at").notNull(),
  },
  (t) => [
    unique("engagement_item_owner_key").on(t.userId, t.id),
    unique("engagement_item_external_key").on(t.userId, t.externalId),
    foreignKey({ columns: [t.userId, t.postId], foreignColumns: [post.userId, post.id] }).onDelete("cascade"),
    index("engagement_item_user_idx").on(t.userId, t.kind, t.receivedAt),
    check("engagement_item_kind_check", sql`${t.kind} in ('comment', 'external_post', 'connection', 'message')`),
  ],
);

/** The user's answer to one item. Approvals of type "engagement" point here. */
export const engagementDraft = pgTable(
  "engagement_draft",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    itemId: uuid("item_id").notNull().unique(),
    body: text("body").notNull(),
    origin: text("origin").$type<"manual" | "ai">().notNull(),
    status: text("status").$type<EngagementStatus>().notNull().default("pending_approval"),
    revision: integer("revision").notNull().default(1),
    externalId: text("external_id"),
    sentAt: time("sent_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.itemId], foreignColumns: [engagementItem.userId, engagementItem.id] }).onDelete("cascade"),
    check("engagement_draft_status_check", sql`${t.status} in ('pending_approval', 'sent')`),
    check("engagement_draft_sent_check", sql`(${t.status} = 'sent') = (${t.sentAt} is not null)`),
  ],
);

// --- Analytics ---

/** The totals of one post at the end of one day in the user's time zone. */
export const postMetricSnapshot = pgTable(
  "post_metric_snapshot",
  {
    userId: userId(),
    postId: uuid("post_id").notNull(),
    day: date("day").notNull(),
    source: text("source").$type<"mock">().notNull(),
    impressions: integer("impressions").notNull(),
    reactions: integer("reactions").notNull(),
    comments: integer("comments").notNull(),
    shares: integer("shares").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.day] }),
    foreignKey({ columns: [t.userId, t.postId], foreignColumns: [post.userId, post.id] }).onDelete("cascade"),
    index("post_metric_snapshot_user_idx").on(t.userId, t.day),
  ],
);

// --- Assistant ---

export const conversation = pgTable(
  "conversation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    title: text("title").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("conversation_owner_key").on(t.userId, t.id), index("conversation_user_idx").on(t.userId, t.updatedAt)],
);

export const message = pgTable(
  "message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    conversationId: uuid("conversation_id").notNull(),
    role: text("role").$type<"user" | "assistant">().notNull(),
    content: text("content").notNull(),
    /** What the assistant looked at, in words for the user. */
    sources: textList("sources"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.conversationId], foreignColumns: [conversation.userId, conversation.id] }).onDelete("cascade"),
    index("message_conversation_idx").on(t.userId, t.conversationId, t.createdAt),
  ],
);

// --- Operations ---

/** System table: alerts for the operator. Holds no user content. */
export const alertLog = pgTable(
  "alert_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<AlertKind>().notNull(),
    /** Unique, so the same event is reported only once. */
    key: text("key").notNull().unique(),
    /** Internal reference, such as a publication ID. */
    reference: text("reference"),
    createdAt: createdAt(),
    /** Empty until an email is accepted, so a failed email is sent again. */
    sentAt: time("sent_at"),
    /** Reported in a summary instead of its own email. */
    summarized: boolean("summarized").notNull().default(false),
  },
  (t) => [index("alert_log_kind_idx").on(t.kind, t.sentAt)],
);

export const auditEvent = pgTable(
  "audit_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    action: text("action").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_event_user_idx").on(t.userId, t.createdAt)],
);

/** System table: one row per background service, with no user content. */
export const workerHeartbeat = pgTable("worker_heartbeat", {
  service: text("service").primaryKey(),
  lastSeenAt: time("last_seen_at").notNull(),
});
