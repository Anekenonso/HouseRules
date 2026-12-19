-- Mainnet-ready network labelling + proof disclosure fields.
-- Existing households/proof/alert rows are testnet history and stay
-- testnet. New rows default to mainnet; application code always writes
-- the active network explicitly, so a testnet deployment still writes
-- testnet rows. Proof queries filter by network, so testnet rows never
-- appear as mainnet proof.
ALTER TABLE "households" ADD COLUMN "network" text DEFAULT 'testnet' NOT NULL;--> statement-breakpoint
ALTER TABLE "households" ALTER COLUMN "network" SET DEFAULT 'mainnet';--> statement-breakpoint
ALTER TABLE "households" ADD CONSTRAINT "households_network_check" CHECK ("households"."network" IN ('testnet', 'mainnet'));--> statement-breakpoint
ALTER TABLE "proof_rows" ALTER COLUMN "network" SET DEFAULT 'mainnet';--> statement-breakpoint
ALTER TABLE "proof_rows" DROP CONSTRAINT "proof_rows_network_check";--> statement-breakpoint
ALTER TABLE "proof_rows" ADD CONSTRAINT "proof_rows_network_check" CHECK ("proof_rows"."network" IN ('testnet', 'mainnet'));--> statement-breakpoint
ALTER TABLE "alert_events" ALTER COLUMN "network" SET DEFAULT 'mainnet';--> statement-breakpoint
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_network_check" CHECK ("alert_events"."network" IN ('testnet', 'mainnet'));--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "funding_source" text;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "seeded_amount_stroops" text;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "pair_label" text;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "repeat_of_tx_hash" text;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "exit_gross_kobo" bigint;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "exit_fee_kobo" bigint;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "exit_net_kobo" bigint;--> statement-breakpoint
ALTER TABLE "proof_rows" ADD COLUMN "exit_app" text;--> statement-breakpoint
CREATE INDEX "households_network_idx" ON "households" USING btree ("network");--> statement-breakpoint
CREATE INDEX "proof_rows_network_idx" ON "proof_rows" USING btree ("network");
--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "pilot_approved" boolean DEFAULT false NOT NULL;
