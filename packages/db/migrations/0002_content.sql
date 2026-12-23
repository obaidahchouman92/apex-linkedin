CREATE TABLE "approval" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"item_type" text NOT NULL,
	"item_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "brand_profile" (
	"user_id" text PRIMARY KEY NOT NULL,
	"biography" text DEFAULT '' NOT NULL,
	"background" text DEFAULT '' NOT NULL,
	"audience" text DEFAULT '' NOT NULL,
	"ideal_customer" text DEFAULT '' NOT NULL,
	"tone" text DEFAULT '' NOT NULL,
	"writing_style" text DEFAULT '' NOT NULL,
	"guidelines" text DEFAULT '' NOT NULL,
	"preferred_wording" text DEFAULT '' NOT NULL,
	"pillars" text[] DEFAULT '{}'::text[] NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"core_messages" text[] DEFAULT '{}'::text[] NOT NULL,
	"restricted_topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"calls_to_action" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', "knowledge_entry"."title" || ' ' || "knowledge_entry"."content")) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "post" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"origin" text DEFAULT 'manual' NOT NULL,
	"provider" text DEFAULT 'mock' NOT NULL,
	"target_account" text DEFAULT 'mock' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"scheduled_at" timestamp with time zone,
	"rejection_reason" text,
	"search" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', "post"."body")) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_owner_key" UNIQUE("user_id","id"),
	CONSTRAINT "post_status_check" CHECK ("post"."status" in ('draft', 'pending_approval', 'scheduled', 'published', 'failed')),
	CONSTRAINT "post_scheduled_check" CHECK ("post"."status" <> 'scheduled' or "post"."scheduled_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "post_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"post_id" uuid NOT NULL,
	"body" text NOT NULL,
	"origin" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "approval" ADD CONSTRAINT "approval_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_profile" ADD CONSTRAINT "brand_profile_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_entry" ADD CONSTRAINT "knowledge_entry_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_version" ADD CONSTRAINT "post_version_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_version" ADD CONSTRAINT "post_version_user_id_post_id_post_user_id_id_fk" FOREIGN KEY ("user_id","post_id") REFERENCES "public"."post"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "approval_active_key" ON "approval" USING btree ("user_id","item_type","item_id") WHERE "approval"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "knowledge_entry_user_idx" ON "knowledge_entry" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "knowledge_entry_search_idx" ON "knowledge_entry" USING gin ("search");--> statement-breakpoint
CREATE INDEX "post_user_idx" ON "post" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "post_due_idx" ON "post" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE INDEX "post_search_idx" ON "post" USING gin ("search");--> statement-breakpoint
CREATE INDEX "post_version_post_idx" ON "post_version" USING btree ("user_id","post_id","created_at");