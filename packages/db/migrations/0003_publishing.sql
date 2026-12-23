-- Moved to the top by hand: the publication table refers to this key.
ALTER TABLE "approval" ADD CONSTRAINT "approval_owner_key" UNIQUE("user_id","id");
--> statement-breakpoint
CREATE TABLE "alert_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"summarized" boolean DEFAULT false NOT NULL,
	CONSTRAINT "alert_log_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "publication" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"post_id" uuid NOT NULL,
	"approval_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"provider" text NOT NULL,
	"target_account" text NOT NULL,
	"state" text NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"sending_since" timestamp with time zone,
	"error_code" text,
	"external_id" text,
	"published_at" timestamp with time zone,
	"checked_by_user_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publication_approval_id_unique" UNIQUE("approval_id"),
	CONSTRAINT "publication_owner_key" UNIQUE("user_id","id"),
	CONSTRAINT "publication_state_check" CHECK ("publication"."state" in ('pending', 'sending', 'published', 'failed', 'unknown', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "publication_attempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"publication_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"outcome" text NOT NULL,
	"error_code" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "publication_attempt_number_key" UNIQUE("publication_id","number")
);
--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_user_id_post_id_post_user_id_id_fk" FOREIGN KEY ("user_id","post_id") REFERENCES "public"."post"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_user_id_approval_id_approval_user_id_id_fk" FOREIGN KEY ("user_id","approval_id") REFERENCES "public"."approval"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_attempt" ADD CONSTRAINT "publication_attempt_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_attempt" ADD CONSTRAINT "publication_attempt_user_id_publication_id_publication_user_id_id_fk" FOREIGN KEY ("user_id","publication_id") REFERENCES "public"."publication"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alert_log_kind_idx" ON "alert_log" USING btree ("kind","sent_at");--> statement-breakpoint
CREATE INDEX "publication_post_idx" ON "publication" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "publication_state_idx" ON "publication" USING btree ("state","sending_since");
