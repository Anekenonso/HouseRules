/**
 * Pure demo-state logic for the HouseRules Phase 1 UI.
 *
 * One shared, client-side state drives every surface (payer, spender,
 * seller, proof) so an action on one screen is visible on the others:
 * pausing as payer refuses the spender, an approved spender payment
 * grows the seller claim balance and the payer feed, and so on.
 *
 * This is a simulation. Nothing here touches a chain, a bank, or real
 * money; simulated payments/refusals are hashless by construction
 * (`hash: null` on every record). Money is integer kobo throughout.
 */
import { DEMO, type DemoSellerSeed, type SellerStatus } from "@/lib/demo-data";

export type SpenderStatus = "active" | "paused" | "revoked";
export type RecordStatus = "approved" | "refused" | "info";

export interface DemoRecord {
  id: string;
  at: string;
  title: string;
  detail: string;
  amountKobo?: number;
  status: RecordStatus;
  /** Simulated rows never carry a hash. */
  hash: null;
}

export interface SellerPayment {
  id: string;
  label: string;
  amountKobo: number;
  at: string;
}

export interface DemoState {
  balanceKobo: number;
  capKobo: number;
  windowLabel: string;
  spentKobo: number;
  spenderStatus: SpenderStatus;
  invite: { name: string; contact: string; status: "pending" | "accepted" } | null;
  sellers: DemoSellerSeed[];
  records: DemoRecord[];
  sellerClaimKobo: number;
  sellerPayments: SellerPayment[];
  seq: number;
}

export function initialDemoState(): DemoState {
  return {
    balanceKobo: DEMO.payer.balanceKobo,
    capKobo: DEMO.payer.capKobo,
    windowLabel: DEMO.payer.windowLabel,
    spentKobo: DEMO.payer.spentKobo,
    spenderStatus: "active",
    invite: null,
    sellers: DEMO.sellers.map((s) => ({ ...s })),
    records: [
      {
        id: "seed-record",
        at: "Example",
        title: "₦6,200 spent so far in this window",
        detail: "Example history at approved sellers. No public receipt — nothing was submitted.",
        amountKobo: DEMO.payer.spentKobo,
        status: "info",
        hash: null,
      },
    ],
    sellerClaimKobo: DEMO.sellerClaim.grossKobo,
    sellerPayments: DEMO.sellerClaim.payments.map((p) => ({ ...p })),
    seq: 1,
  };
}

/** Left to spend now under the rolling cap (never negative). */
export function remainingKobo(state: Pick<DemoState, "capKobo" | "spentKobo">): number {
  return Math.max(state.capKobo - state.spentKobo, 0);
}

/**
 * Unused set-aside the payer can sweep back: everything above what the
 * spender could still spend. After a revoke, the whole balance sweeps.
 */
export function sweepableKobo(state: DemoState): number {
  const keep = state.spenderStatus === "revoked" ? 0 : remainingKobo(state);
  return Math.max(state.balanceKobo - keep, 0);
}

/** Demo funding quote: naira in → approximate dollars set aside. */
export function fundQuoteUsdCents(amountKobo: number): number {
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) return 0;
  // kobo → naira (÷100) → dollars (÷rate) → cents (×100) = kobo ÷ rate.
  return Math.round(amountKobo / DEMO.demoNairaPerUsd);
}

/** Exact-net seller exit quote. Seller bears the fee; no percentage. */
export function demoExitQuote(amountKobo: number): { grossKobo: number; feeKobo: number; netKobo: number } | null {
  const feeKobo = DEMO.sellerClaim.demoExitFeeKobo;
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= feeKobo) return null;
  return { grossKobo: amountKobo, feeKobo, netKobo: amountKobo - feeKobo };
}

export type PaymentVerdict =
  | { ok: true }
  | { ok: false; code: string; title: string; plain: string; nextStep: string };

const REFUSE = {
  invalid: { code: "invalid_amount", title: "Enter an amount above zero", plain: "Payments of zero or less are refused by the account.", nextStep: "Enter an amount and try again." },
  paused: { code: "paused", title: "Spending is paused", plain: "The payer paused this spending permission, so the account refused the payment.", nextStep: "Ask the payer to turn spending back on." },
  revoked: { code: "revoked", title: "Spending permission removed", plain: "The payer revoked this delegation, so the account refused the payment.", nextStep: "Ask the payer to set spending up again." },
  unapproved: { code: "recipient_not_allowed", title: "Seller not approved", plain: "This seller is not on the approved list, so the account refused the payment.", nextStep: "Request the seller, or ask the payer to add them first." },
  cooling: { code: "seller_cooling", title: "Seller still in the waiting period", plain: "New sellers wait 24 hours before the first payment, so this was refused.", nextStep: "Wait for the waiting period to finish, then start with a small first payment." },
  firstCap: { code: "first_payment_cap", title: "Over the first-payment cap", plain: "A new seller's first payment is capped at ₦1,000 while trust is established.", nextStep: "Try ₦1,000 or less for the first payment." },
  overCap: { code: "spending_limit_exceeded", title: "Over the spending cap", plain: "This amount would go over the cap the payer set, so the account refused it.", nextStep: "Try a smaller amount, or ask the payer to raise the cap." },
  balance: { code: "insufficient_balance", title: "Not enough set aside", plain: "The set-aside balance does not cover this amount.", nextStep: "Ask the payer to fund the account." },
} as const;

/** Evaluate a spender payment against the demo rules, in refusal order. */
export function evaluatePayment(state: DemoState, sellerId: string, amountKobo: number): PaymentVerdict {
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) return { ok: false, ...REFUSE.invalid };
  if (state.spenderStatus === "paused") return { ok: false, ...REFUSE.paused };
  if (state.spenderStatus === "revoked") return { ok: false, ...REFUSE.revoked };
  const seller = state.sellers.find((s) => s.id === sellerId);
  if (!seller || seller.status === "unapproved" || seller.status === "requested") return { ok: false, ...REFUSE.unapproved };
  if (seller.status === "cooling") return { ok: false, ...REFUSE.cooling };
  if (seller.firstPaymentCapKobo !== undefined && amountKobo > seller.firstPaymentCapKobo) return { ok: false, ...REFUSE.firstCap };
  if (amountKobo > remainingKobo(state)) return { ok: false, ...REFUSE.overCap };
  if (amountKobo > state.balanceKobo) return { ok: false, ...REFUSE.balance };
  return { ok: true };
}

export type DemoAction =
  | { type: "fund"; amountKobo: number; at: string }
  | { type: "invite"; name: string; contact: string; at: string }
  | { type: "invite-accepted"; at: string }
  | { type: "set-cap"; capKobo: number; windowLabel: string; at: string }
  | { type: "add-seller"; name: string; detail: string; at: string }
  | { type: "request-seller"; name: string; detail: string; at: string }
  | { type: "approve-request"; sellerId: string; at: string }
  | { type: "remove-seller"; sellerId: string; at: string }
  | { type: "complete-cooling"; sellerId: string; at: string }
  | { type: "pause" | "resume" | "revoke" | "reinstate"; at: string }
  | { type: "sweep"; at: string }
  | { type: "pay"; sellerId: string; amountKobo: number; at: string }
  | { type: "exit-seller"; amountKobo: number; at: string }
  | { type: "reset" }
  /** Replace state wholesale (localStorage hydration / tab sync). */
  | { type: "hydrate"; state: DemoState };

function withRecord(state: DemoState, record: Omit<DemoRecord, "id" | "hash">): DemoState {
  const next: DemoRecord = { ...record, id: `rec-${state.seq}`, hash: null };
  return { ...state, seq: state.seq + 1, records: [next, ...state.records].slice(0, 40) };
}

function slug(name: string, seq: number): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "seller";
  return `${base}-${seq}`;
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "reset":
      return initialDemoState();
    case "hydrate":
      return action.state;
    case "fund": {
      if (!Number.isSafeInteger(action.amountKobo) || action.amountKobo <= 0) return state;
      return withRecord(
        { ...state, balanceKobo: state.balanceKobo + action.amountKobo },
        { at: action.at, title: "Payer funded the set-aside (demo)", detail: "Simulated funding quote — no money moved.", amountKobo: action.amountKobo, status: "info" },
      );
    }
    case "invite":
      return withRecord(
        { ...state, invite: { name: action.name, contact: action.contact, status: "pending" } },
        { at: action.at, title: `Invite sent to ${action.name} (demo)`, detail: "Demo invite link only — nothing was sent.", status: "info" },
      );
    case "invite-accepted": {
      if (!state.invite) return state;
      return withRecord(
        { ...state, invite: { ...state.invite, status: "accepted" } },
        { at: action.at, title: `${state.invite.name} accepted the invite (demo)`, detail: "Simulated enrolment. Passkey support varies by phone.", status: "info" },
      );
    }
    case "set-cap": {
      if (!Number.isSafeInteger(action.capKobo) || action.capKobo <= 0) return state;
      return withRecord(
        { ...state, capKobo: action.capKobo, windowLabel: action.windowLabel },
        { at: action.at, title: "Spending cap updated (demo)", detail: `New rolling cap over ${action.windowLabel}. Nothing was written on-chain.`, amountKobo: action.capKobo, status: "info" },
      );
    }
    case "add-seller":
    case "request-seller": {
      const name = action.name.trim();
      if (!name) return state;
      const status: SellerStatus = action.type === "add-seller" ? "cooling" : "requested";
      const seller: DemoSellerSeed = {
        id: slug(name, state.seq),
        name,
        detail: action.detail.trim() || "Digital seller · HouseRules balance",
        kind: "claim",
        status,
        firstPaymentCapKobo: DEMO.newSeller.firstPaymentCapKobo,
      };
      return withRecord(
        { ...state, sellers: [...state.sellers, seller] },
        {
          at: action.at,
          title: status === "cooling" ? `Seller added: ${name} — waiting period` : `Seller requested: ${name}`,
          detail:
            status === "cooling"
              ? "24-hour waiting period, then a ₦1,000 first-payment cap. Example only."
              : "Waiting for the payer to approve. Demo only.",
          status: "info",
        },
      );
    }
    case "approve-request": {
      const seller = state.sellers.find((s) => s.id === action.sellerId);
      if (!seller || seller.status !== "requested") return state;
      return withRecord(
        { ...state, sellers: state.sellers.map((s) => (s.id === seller.id ? { ...s, status: "cooling" as SellerStatus } : s)) },
        { at: action.at, title: `Request approved: ${seller.name} — waiting period`, detail: "24-hour waiting period, then a ₦1,000 first-payment cap. Example only.", status: "info" },
      );
    }
    case "remove-seller": {
      const seller = state.sellers.find((s) => s.id === action.sellerId);
      if (!seller || seller.id === "unknown") return state;
      return withRecord(
        { ...state, sellers: state.sellers.filter((s) => s.id !== seller.id) },
        { at: action.at, title: `Seller removed: ${seller.name} (demo)`, detail: "Payments to this seller would now be refused.", status: "info" },
      );
    }
    case "complete-cooling": {
      const seller = state.sellers.find((s) => s.id === action.sellerId);
      if (!seller || seller.status !== "cooling") return state;
      return withRecord(
        { ...state, sellers: state.sellers.map((s) => (s.id === seller.id ? { ...s, status: "approved" as SellerStatus } : s)) },
        { at: action.at, title: `Cooling complete: ${seller.name} (demo time-skip)`, detail: "First payment still capped at ₦1,000.", status: "info" },
      );
    }
    case "pause":
      if (state.spenderStatus !== "active") return state;
      return withRecord({ ...state, spenderStatus: "paused" },
        { at: action.at, title: "Spending paused by payer (demo)", detail: "Rule and cap history survive a pause; payments are refused until resumed.", status: "info" });
    case "resume":
      if (state.spenderStatus !== "paused") return state;
      return withRecord({ ...state, spenderStatus: "active" },
        { at: action.at, title: "Spending resumed (demo)", detail: "Earlier spend in the window still counts against the cap.", status: "info" });
    case "revoke":
      if (state.spenderStatus === "revoked") return state;
      return withRecord({ ...state, spenderStatus: "revoked" },
        { at: action.at, title: "Spending permission revoked (demo)", detail: "Unused set-aside stays the payer's and can be swept back.", status: "info" });
    case "reinstate":
      if (state.spenderStatus !== "revoked") return state;
      // A real re-delegation starts fresh (new rule, cap history and
      // allowlist reset). The demo restores the sample seller list so
      // the walkthrough can continue; the UI labels this honestly.
      return withRecord({ ...state, spenderStatus: "active", spentKobo: 0 },
        { at: action.at, title: "Fresh spending permission created (demo)", detail: "Cap history reset. In the product the seller list would be re-approved from scratch.", status: "info" });
    case "sweep": {
      const amountKobo = sweepableKobo(state);
      if (amountKobo <= 0) return state;
      return withRecord({ ...state, balanceKobo: state.balanceKobo - amountKobo },
        { at: action.at, title: "Unused set-aside swept back (demo)", detail: "Simulated return to the payer — no money moved.", amountKobo, status: "info" });
    }
    case "pay": {
      const seller = state.sellers.find((s) => s.id === action.sellerId);
      const verdict = evaluatePayment(state, action.sellerId, action.amountKobo);
      if (!verdict.ok) {
        return withRecord(state, {
          at: action.at,
          title: `Refused: ${verdict.title}`,
          detail: `${seller?.name ?? "Seller"} · example refusal — no public receipt, balances unchanged.`,
          amountKobo: Number.isSafeInteger(action.amountKobo) && action.amountKobo > 0 ? action.amountKobo : undefined,
          status: "refused",
        });
      }
      if (!seller) return state;
      const isClaim = seller.kind === "claim";
      const next: DemoState = {
        ...state,
        balanceKobo: state.balanceKobo - action.amountKobo,
        spentKobo: state.spentKobo + action.amountKobo,
        sellers: state.sellers.map((s) => (s.id === seller.id ? { ...s, firstPaymentCapKobo: undefined } : s)),
        sellerClaimKobo: isClaim ? state.sellerClaimKobo + action.amountKobo : state.sellerClaimKobo,
        sellerPayments: isClaim
          ? [{ id: `pay-${state.seq}`, label: `${seller.name} · spender payment`, amountKobo: action.amountKobo, at: action.at }, ...state.sellerPayments]
          : state.sellerPayments,
      };
      return withRecord(next, {
        at: action.at,
        title: `Paid ${seller.name} (demo)`,
        detail: isClaim
          ? "Simulated approval — no hash. Claim balance grew; that is dollars on-chain, not naira in a bank."
          : "Example payment — no public receipt. Airtime/data would be delivered by the provider; that step is not live yet.",
        amountKobo: action.amountKobo,
        status: "approved",
      });
    }
    case "exit-seller": {
      const quote = demoExitQuote(action.amountKobo);
      if (!quote || action.amountKobo > state.sellerClaimKobo) return state;
      return withRecord(
        { ...state, sellerClaimKobo: state.sellerClaimKobo - action.amountKobo },
        {
          at: action.at,
          title: "Seller exit recorded (demo)",
          detail: "Exact-net demo quote confirmed. Partner payout is not live — no naira landed in a bank / OPay account.",
          amountKobo: quote.netKobo,
          status: "info",
        },
      );
    }
  }
}

export function sellerStatusLabel(status: SellerStatus): string {
  switch (status) {
    case "approved": return "Approved";
    case "cooling": return "Waiting · 24h";
    case "requested": return "Requested · awaiting payer";
    case "unapproved": return "Not approved";
  }
}
