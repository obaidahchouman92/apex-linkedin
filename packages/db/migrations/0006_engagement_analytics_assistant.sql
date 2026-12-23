CREATE TABLE "conversation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_owner_key" UNIQUE("user_id","id")
);
--> statement-breakpoint
CREATE TABLE "engagement_draft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"item_id" uuid NOT NULL,
	"body" text NOT NULL,
	"origin" text NOT NULL,
	"status" text DEFAULT 'pending_approval' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"external_id" text,
	"sent_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "engagement_draft_item_id_unique" UNIQUE("item_id"),
	CONSTRAINT "engagement_draft_status_check" CHECK ("engagement_draft"."status" in ('pending_approval', 'sent')),
	CONSTRAINT "engagement_draft_sent_check" CHECK (("engagement_draft"."status" = 'sent') = ("engagement_draft"."sent_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "engagement_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"post_id" uuid,
	"author_name" text NOT NULL,
	"author_headline" text DEFAULT '' NOT NULL,
	"content" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "engagement_item_owner_key" UNIQUE("user_id","id"),
	CONSTRAINT "engagement_item_external_key" UNIQUE("user_id","external_id"),
	CONSTRAINT "engagement_item_kind_check" CHECK ("engagement_item"."kind" in ('comment', 'external_post', 'connection', 'message'))
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "post_metric_snapshot" (
	"user_id" text NOT NULL,
	"post_id" uuid NOT NULL,
	"day" date NOT NULL,
	"source" text NOT NULL,
	"impressions" integer NOT NULL,
	"reactions" integer NOT NULL,
	"comments" integer NOT NULL,
	"shares" integer NOT NULL,
	CONSTRAINT "post_metric_snapshot_post_id_day_pk" PRIMARY KEY("post_id","day")
);
--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_draft" ADD CONSTRAINT "engagement_draft_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_draft" ADD CONSTRAINT "engagement_draft_user_id_item_id_engagement_item_user_id_id_fk" FOREIGN KEY ("user_id","item_id") REFERENCES "public"."engagement_item"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_item" ADD CONSTRAINT "engagement_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagement_item" ADD CONSTRAINT "engagement_item_user_id_post_id_post_user_id_id_fk" FOREIGN KEY ("user_id","post_id") REFERENCES "public"."post"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_user_id_conversation_id_conversation_user_id_id_fk" FOREIGN KEY ("user_id","conversation_id") REFERENCES "public"."conversation"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_metric_snapshot" ADD CONSTRAINT "post_metric_snapshot_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_metric_snapshot" ADD CONSTRAINT "post_metric_snapshot_user_id_post_id_post_user_id_id_fk" FOREIGN KEY ("user_id","post_id") REFERENCES "public"."post"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_user_idx" ON "conversation" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "engagement_item_user_idx" ON "engagement_item" USING btree ("user_id","kind","received_at");--> statement-breakpoint
CREATE INDEX "message_conversation_idx" ON "message" USING btree ("user_id","conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "post_metric_snapshot_user_idx" ON "post_metric_snapshot" USING btree ("user_id","day");