/**
 * HouseRules Phase 1 Module A — core domain.
 * Pure TypeScript: household state machine, payment intents + idempotency,
 * records/alerts, proof rows with honest limits, seller claim ledger.
 * Zod schemas live in ./schemas for API/DB boundaries.
 */
export * from "./types";
export * from "./hash";
export * from "./events";
export * from "./household";
export * from "./payment-intent";
export * from "./proof";
export * from "./seller-claim-ledger";
export * from "./schemas";
