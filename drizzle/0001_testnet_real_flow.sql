CREATE TABLE "invites" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"role" text NOT NULL,
	"member_id" text,
	"seller_id" text,
	"token_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "smart_account" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "token" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "cap_stroops" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "spender_rule_id" integer;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "deploy_tx_hash" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "fund_tx_hash" text;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "chain_status" text DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "signer_kind" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "signer_public_key" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "credential_id" text;--> statement-breakpoint
ALTER TABLE "sellers" ADD COLUMN "claim_address" text;--> statement-breakpoint
ALTER TABLE "sellers" ADD COLUMN "signer_kind" text;--> statement-breakpoint
ALTER TABLE "sellers" ADD COLUMN "signer_public_key" text;--> statement-breakpoint
ALTER TABLE "sellers" ADD COLUMN "credential_id" text;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invites_token_hash_unique" ON "invites" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "invites_household_idx" ON "invites" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_unique" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_household_idx" ON "sessions" USING btree ("household_id");