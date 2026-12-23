CREATE TABLE "linkedin_connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"member_id" text NOT NULL,
	"member_name" text NOT NULL,
	"scopes" text NOT NULL,
	"token_ciphertext" text NOT NULL,
	"token_nonce" text NOT NULL,
	"token_key_version" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"invalid" boolean DEFAULT false NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "linkedin_connection_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "oauth_state" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "linkedin_connection" ADD CONSTRAINT "linkedin_connection_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_state" ADD CONSTRAINT "oauth_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_state" ADD CONSTRAINT "oauth_state_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_state_session_idx" ON "oauth_state" USING btree ("session_id");--> statement-breakpoint
CREATE FUNCTION "refuse_real_linkedin_for_demo"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM "user" WHERE "id" = NEW."user_id" AND "is_demo") THEN
		RAISE EXCEPTION 'The demo account cannot use the real LinkedIn';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "linkedin_connection_not_demo" BEFORE INSERT OR UPDATE OF "user_id" ON "linkedin_connection" FOR EACH ROW EXECUTE FUNCTION "refuse_real_linkedin_for_demo"();--> statement-breakpoint
CREATE TRIGGER "post_not_demo" BEFORE INSERT OR UPDATE OF "user_id", "provider" ON "post" FOR EACH ROW WHEN (NEW."provider" = 'official') EXECUTE FUNCTION "refuse_real_linkedin_for_demo"();--> statement-breakpoint
CREATE TRIGGER "publication_not_demo" BEFORE INSERT OR UPDATE OF "user_id", "provider" ON "publication" FOR EACH ROW WHEN (NEW."provider" = 'official') EXECUTE FUNCTION "refuse_real_linkedin_for_demo"();
