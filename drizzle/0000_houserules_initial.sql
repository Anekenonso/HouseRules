CREATE TABLE "alert_events" (
	"id" text PRIMARY KEY NOT NULL,
	"network" text DEFAULT 'testnet' NOT NULL,
	"type" text NOT NULL,
	"severity" text NOT NULL,
	"code" text NOT NULL,
	"tx_hash" text,
	"refusal_code" integer,
	"message" text,
	"webhook_attempted" boolean DEFAULT false NOT NULL,
	"webhook_ok" boolean,
	"webhook_status" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alerts" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"event_id" text NOT NULL,
	"type" text NOT NULL,
	"severity" text NOT NULL,
	"audience" text NOT NULL,
	"actor_id" text,
	"subject_id" text,
	"amount_kobo" bigint,
	"message" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "households" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_tier" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"payer_id" text NOT NULL,
	"balance_kobo" bigint DEFAULT 0 NOT NULL,
	"total_swept_kobo" bigint DEFAULT 0 NOT NULL,
	"cap_kobo" bigint,
	"cap_window_hours" integer,
	"rules_expires_at" timestamp with time zone,
	"rules_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_records" (
	"key" text PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"envelope_hash" text NOT NULL,
	"state" text DEFAULT 'in_flight' NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "members" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"role" text NOT NULL,
	"first_name" text NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"invited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"joined_at" timestamp with time zone,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_intents" (
	"idempotency_key" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"spender_id" text NOT NULL,
	"seller_id" text NOT NULL,
	"amount_kobo" bigint NOT NULL,
	"note" text,
	"status" text DEFAULT 'created' NOT NULL,
	"tx_hash" text,
	"refusal_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proof_rows" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text,
	"kind" text NOT NULL,
	"network" text DEFAULT 'testnet' NOT NULL,
	"simulated" boolean DEFAULT false NOT NULL,
	"tx_hash" text,
	"ledger" bigint,
	"smart_account" text,
	"seller" text,
	"token" text,
	"amount_stroops" text,
	"amount_kobo" bigint,
	"refusal_code" integer,
	"seller_name" text DEFAULT '' NOT NULL,
	"consent_tier" text DEFAULT 'public_anonymous' NOT NULL,
	"attestation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proof_rows_simulated_hash_check" CHECK (("proof_rows"."simulated" = true AND "proof_rows"."tx_hash" IS NULL) OR ("proof_rows"."simulated" = false AND "proof_rows"."tx_hash" IS NOT NULL)),
	CONSTRAINT "proof_rows_network_check" CHECK ("proof_rows"."network" = 'testnet')
);
--> statement-breakpoint
CREATE TABLE "sellers" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"display_name" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'cooling' NOT NULL,
	"first_payment_cap_kobo" bigint NOT NULL,
	"cooling_until" timestamp with time zone NOT NULL,
	"claim_enrolled" boolean DEFAULT false NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD CONSTRAINT "proof_rows_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sellers" ADD CONSTRAINT "sellers_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alert_events_created_idx" ON "alert_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "alert_events_type_idx" ON "alert_events" USING btree ("type");--> statement-breakpoint
CREATE INDEX "alerts_household_idx" ON "alerts" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "alerts_household_created_idx" ON "alerts" USING btree ("household_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_envelope_unique" ON "idempotency_records" USING btree ("envelope_hash");--> statement-breakpoint
CREATE INDEX "idempotency_state_idx" ON "idempotency_records" USING btree ("state");--> statement-breakpoint
CREATE INDEX "members_household_idx" ON "members" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "payment_intents_household_idx" ON "payment_intents" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "payment_intents_spender_idx" ON "payment_intents" USING btree ("spender_id");--> statement-breakpoint
CREATE INDEX "proof_rows_household_idx" ON "proof_rows" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "proof_rows_tx_hash_idx" ON "proof_rows" USING btree ("tx_hash");--> statement-breakpoint
CREATE INDEX "proof_rows_created_idx" ON "proof_rows" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "proof_rows_tx_kind_unique" ON "proof_rows" USING btree ("tx_hash","kind");--> statement-breakpoint
CREATE INDEX "sellers_household_idx" ON "sellers" USING btree ("household_id");