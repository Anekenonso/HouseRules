import { pgTable, text, timestamp, bigint } from "drizzle-orm/pg-core";
export const proofRows = pgTable("proof_rows", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  txHash: text("tx_hash"),
  amountKobo: bigint("amount_kobo", { mode: "number" }),
  attestation: text("attestation"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
