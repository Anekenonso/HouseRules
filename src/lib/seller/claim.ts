/**
 * HouseRules — seller claim enrolment: sequencing, sponsorship, guards.
 *
 * Repo path: src/lib/seller/claim.ts  (handoff §3, §5.5, §7 Phase 1.4–1.5,
 * §7A claim gate, §8 authority table). Narrative + phone matrix:
 * docs/SELLER-CLAIM.md. Exit pricing: docs/EXIT-QUOTE.md.
 *
 * Locked seller promise (§2A): claim link + fingerprint/PIN enrolment in
 * ~30s (hard limit ~1 min), install nothing, no KYC to RECEIVE, seller
 * holds 0 XLM, sponsored fees/reserves/trustline, exact approved amount
 * in claim balance, seller bears their own chosen exit fee, HouseRules
 * adds no exit fee and no percentage anywhere. Claim balance is dollars
 * on-chain — never described as naira in a bank/OPay account.
 *
 * Two claim-account kinds, labelled per seller (§7A):
 *  A. "classic-ed25519" — device key (../auth/device-key.ts) IS the
 *     classic G-account signer. Enrolment = one sponsored sandwich tx:
 *     BeginSponsoringFutureReserves(sponsor→seller)
 *       + CreateAccount(seller, startingBalance 0)
 *       + ChangeTrust(USDC)            [source = seller]
 *       + EndSponsoringFutureReserves  [source = seller]
 *     Seller signs (device key), sponsor signs + pays fee. Seller ends
 *     with 0 XLM; sponsor carries account (2×baseReserve) + trustline
 *     (1×baseReserve) reserves. Later seller txs are fee-bumped /
 *     relayer-sourced so she still needs no XLM to move her USDC.
 *  B. "smart-passkey" — P-256 passkey cannot sign a classic account, so
 *     the claim balance sits in a smart account (C address) with a
 *     WebAuthn verifier signer; no trustline needed for SAC USDC.
 *     Deploy/rent sponsored by relayer. VERIFY BEFORE USE at spike:
 *     kit deploy path + rent/TTL actuals (§13 assumptions log).
 *
 * Platform-cannot-move-principal is enforced here as an allowlist over
 * operation kinds for every platform-built enrolment/fee tx, and must
 * also be proven on-chain at the spike (§7A: "platform cannot move
 * claim principal under any admin/recovery path"). Sponsorship gives
 * the sponsor reserve liability only — never signing authority. The
 * sponsor must never be added as a signer, threshold must never be
 * lowered for platform keys, and there is no platform recovery signer
 * on a claim account. Seller key loss = seller backup path + small
 * caps until proven (§8); the platform cannot rescue the balance and
 * copy must say so plainly before money accumulates.
 */

// ---------------------------------------------------------------------------
// StrKey (pure): Ed25519 public key -> G... address, and validation.
// Needed so a device-key seller's address is derivable on-device with
// no SDK round-trip. CRC16-XModem + RFC4648 base32, version byte 6<<3=48.
// ---------------------------------------------------------------------------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function crc16Xmodem(data: Uint8Array): number {
  let crc = 0x0000;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function base32Encode(data: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(s: string): Uint8Array {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s) {
    const idx = B32.indexOf(ch);
    if (idx === -1) throw new Error(`invalid base32 character ${ch}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export const STRKEY_VERSION_ACCOUNT = 48; // 6 << 3 -> 'G'
export const STRKEY_VERSION_CONTRACT = 16; // 2 << 3 -> 'C'

export function encodeStrKey(version: number, payload32: Uint8Array): string {
  if (payload32.length !== 32) throw new Error("StrKey payload must be 32 bytes");
  const body = new Uint8Array(1 + 32);
  body[0] = version;
  body.set(payload32, 1);
  const crc = crc16Xmodem(body);
  const full = new Uint8Array(body.length + 2);
  full.set(body, 0);
  full[body.length] = crc & 0xff; // little-endian checksum
  full[body.length + 1] = (crc >> 8) & 0xff;
  return base32Encode(full);
}

export function decodeStrKey(s: string): { version: number; payload: Uint8Array } {
  if (!/^[A-Z2-7]{56}$/.test(s)) throw new Error("StrKey must be 56 base32 chars");
  const raw = base32Decode(s);
  if (raw.length !== 35) throw new Error("StrKey decoded length must be 35 bytes");
  const body = raw.slice(0, 33);
  const expected = crc16Xmodem(body);
  const got = raw[33] | (raw[34] << 8);
  if (got !== expected) throw new Error("StrKey checksum mismatch");
  return { version: raw[0], payload: raw.slice(1, 33) };
}

export function accountAddressFromPublicKey(publicKeyRaw32: Uint8Array): string {
  return encodeStrKey(STRKEY_VERSION_ACCOUNT, publicKeyRaw32);
}

export function isAccountAddress(s: string): boolean {
  try {
    return decodeStrKey(s).version === STRKEY_VERSION_ACCOUNT;
  } catch {
    return false;
  }
}

export function isContractAddress(s: string): boolean {
  try {
    return decodeStrKey(s).version === STRKEY_VERSION_CONTRACT;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Claim link token (pure validation; issuance/storage is server-side)
// ---------------------------------------------------------------------------

/**
 * Claim links: single-use, expiring, recruited sellers only — unsolicited
 * claim links read as scams (§8). Token is a bearer secret for ENROLMENT
 * only: it can bind a fresh seller key to the invited claim slot, it
 * cannot move any balance (balance only exists after enrolment, at an
 * address whose key the seller generated on her phone). Server stores
 * only a hash of the token; this module validates shape/expiry client-
 * side for plain-language errors. Never log the token, never put it in
 * analytics, strip it from the URL (history.replaceState) after enrol.
 */
export interface ClaimInvite {
  /** opaque invite id (not secret) */
  inviteId: string;
  /** epoch ms; enrolment after this must refuse and ask payer to re-issue */
  expiresAtMs: number;
  /** display name the payer confirmed out-of-band; shown for seller to verify */
  sellerDisplayName: string;
  /** payer display name/role so the seller knows who invited her */
  invitedBy: string;
}

export const CLAIM_TOKEN_MIN_LENGTH = 32; // >=128-bit token, base64url-ish

export function validateClaimTokenShape(token: string): { ok: true } | { ok: false; reason: string } {
  if (typeof token !== "string" || token.length < CLAIM_TOKEN_MIN_LENGTH) {
    return { ok: false, reason: "This claim link is incomplete. Ask for a new link." };
  }
  if (!/^[A-Za-z0-9_-]+$/.test(token)) {
    return { ok: false, reason: "This claim link is damaged. Ask for a new link." };
  }
  return { ok: true };
}

export function claimInviteStatus(
  invite: ClaimInvite,
  nowMs: number,
  alreadyRedeemed: boolean,
): { ok: true } | { ok: false; reason: string } {
  if (alreadyRedeemed) {
    return { ok: false, reason: "This link was already used. If that was not you, tell the person who invited you." };
  }
  if (nowMs > invite.expiresAtMs) {
    return { ok: false, reason: "This link has expired. Ask for a new link — your money is not lost." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Enrolment sequencing (pure plan; tx building lives in stellar/* callers)
// ---------------------------------------------------------------------------

export type ClaimAccountKind = "classic-ed25519" | "smart-passkey";

export interface EnrolmentStep {
  id: string;
  actor: "seller" | "sponsor" | "relayer" | "payer";
  /** plain-language seller-facing label; no crypto jargon (§3 copy rules) */
  sellerCopy: string;
  /** technical detail for builders/logs */
  detail: string;
}

/**
 * The exact sequence. Ordering invariants:
 *  1. Seller key exists on her phone BEFORE any address is allowlisted
 *     or funded — money never sits at an address nobody can sign for,
 *     and never at a platform-generated key.
 *  2. Sponsored account+trustline land in ONE sandwich tx (both parties
 *     sign), so there is no window where the seller needs XLM.
 *  3. Payer allowlists the claim address only after enrolment confirms
 *     on-chain and the payer re-confirms name/address out-of-band;
 *     first-payment cap ~₦1,000 + 24h cooling before cap rises (§3).
 *  4. First payment is small and receipted; seller sees exact amount +
 *     explorer receipt before anyone calls enrolment "done".
 */
export function enrolmentPlan(kind: ClaimAccountKind): EnrolmentStep[] {
  const keyStep: EnrolmentStep =
    kind === "classic-ed25519"
      ? {
          id: "generate-device-key",
          actor: "seller",
          sellerCopy: "Choose a PIN. It unlocks your money on this phone.",
          detail: "Ed25519 device key generated on-device, PIN-encrypted at rest; G address derived locally. Private key never leaves phone.",
        }
      : {
          id: "enrol-passkey",
          actor: "seller",
          sellerCopy: "Use your fingerprint to set up. No password to remember.",
          detail: "WebAuthn passkey on frozen RP domain; P-256 public key registered as smart-account signer. Handoff to Chrome first if in webview.",
        };
  const accountStep: EnrolmentStep =
    kind === "classic-ed25519"
      ? {
          id: "sponsored-account-trustline",
          actor: "sponsor",
          sellerCopy: "Setting up your balance. You pay nothing for this.",
          detail:
            "One sandwich tx: BeginSponsoringFutureReserves + CreateAccount(0 XLM) + ChangeTrust(USDC, source=seller) + EndSponsoringFutureReserves. Seller + sponsor sign; sponsor pays fee and carries 3×baseReserve. Seller holds 0 XLM.",
        }
      : {
          id: "sponsored-smart-account",
          actor: "relayer",
          sellerCopy: "Setting up your balance. You pay nothing for this.",
          detail:
            "Smart account (C address) deployed with WebAuthn verifier signer; relayer sponsors deploy/rent. No trustline needed for SAC USDC. VERIFY rent/TTL actuals at spike.",
        };
  return [
    {
      id: "open-claim-link",
      actor: "seller",
      sellerCopy: "Check this invite is from someone you know.",
      detail: "Single-use expiring token validated; webview detected and handed off to Chrome before any ceremony.",
    },
    keyStep,
    accountStep,
    {
      id: "confirm-onchain",
      actor: "relayer",
      sellerCopy: "Almost done — confirming your balance is ready.",
      detail: "Poll tx to SUCCESS; verify account/trustline (or smart-account signer) on-chain; archive enrolment hash. Retry resubmits same envelope, never rebuilds blindly.",
    },
    {
      id: "payer-allowlists",
      actor: "payer",
      sellerCopy: "The person who invited you confirms your details.",
      detail: "Payer re-confirms seller name/address out-of-band, adds to recipient_guard allowlist; first-payment cap ~₦1,000 + 24h cooling (§3). Spender cannot add sellers.",
    },
    {
      id: "first-payment-receipt",
      actor: "seller",
      sellerCopy: "You will see the exact amount here, with a receipt anyone can check.",
      detail: "First approved payment lands in claim balance; seller sees amount + explorer receipt. Enrolment time + stuck points logged for §7A matrix.",
    },
  ];
}

/**
 * Reserve liability the sponsor carries per classic claim seller, in XLM.
 * baseReserve is a network parameter (0.5 XLM at time of writing) —
 * VERIFY live at spike and record actuals; do not hardcode the product
 * of this function into copy. Smart-passkey kind: rent-based, returns
 * null = measure, don't guess.
 */
export function sponsoredReserveXlm(kind: ClaimAccountKind, baseReserveXlm: number): number | null {
  if (kind === "smart-passkey") return null;
  return 3 * baseReserveXlm; // account (2) + USDC trustline (1)
}

// ---------------------------------------------------------------------------
// Platform-cannot-move-principal guard (pure allowlist over op kinds)
// ---------------------------------------------------------------------------

/**
 * Operation kinds a platform-built transaction touching a claim account
 * may contain. Anything else — setOptions (add signer/threshold),
 * accountMerge, payment FROM seller, changeTrust removing the USDC line
 * with a balance, manageData, clawback, invokeHostFunction moving SAC
 * balance — is refused by construction in app code. The seller's own
 * exit tx is seller-signed; platform only fee-bumps/submits it, and a
 * fee-bump cannot alter the inner tx.
 */
export const PLATFORM_ALLOWED_CLAIM_OPS = [
  "beginSponsoringFutureReserves",
  "createAccount", // startingBalance must be 0 for claim sellers
  "changeTrust", // only ADDING the USDC trustline, source = seller
  "endSponsoringFutureReserves",
  "feeBump", // wrapper only; inner tx seller-signed, unalterable
] as const;

export interface PlannedOp {
  kind: string;
  /** operation source account address, if not tx source */
  source?: string;
  /** createAccount only */
  startingBalanceXlm?: number;
  /** changeTrust only: limit as decimal string; "0" removes the line */
  trustLimit?: string;
  assetCode?: string;
}

export function assertPlatformClaimTxSafe(args: {
  ops: PlannedOp[];
  sellerAddress: string;
  sponsorAddress: string;
}): void {
  if (args.sellerAddress === args.sponsorAddress) {
    throw new Error("sponsor and seller must differ");
  }
  for (const op of args.ops) {
    if (!(PLATFORM_ALLOWED_CLAIM_OPS as readonly string[]).includes(op.kind)) {
      throw new Error(
        `platform tx may not contain "${op.kind}" on a claim account: platform cannot move principal or change signers (§8)`,
      );
    }
    if (op.kind === "createAccount" && op.startingBalanceXlm !== 0) {
      throw new Error("claim account must be created with 0 XLM (sponsored reserves); seller never needs XLM");
    }
    if (op.kind === "changeTrust") {
      if (op.source !== args.sellerAddress) {
        throw new Error("trustline must be sourced by the seller herself (her signature, her account)");
      }
      if (op.assetCode !== "USDC") throw new Error("claim trustline is USDC only in Phase 1");
      if (op.trustLimit === "0") throw new Error("platform tx may not remove the seller trustline");
    }
    if (op.kind === "beginSponsoringFutureReserves" && op.source !== args.sponsorAddress) {
      throw new Error("sponsorship must be sourced by the sponsor");
    }
    if (op.kind === "endSponsoringFutureReserves" && op.source !== args.sellerAddress) {
      throw new Error("sponsorship acceptance must be sourced/signed by the seller");
    }
  }
}

// ---------------------------------------------------------------------------
// Exact-net exit quote arithmetic (pure; venue facts in docs/EXIT-QUOTE.md)
// ---------------------------------------------------------------------------

export interface ExitQuoteInput {
  /** claim balance being exited, USDC (dollars). */
  grossUsdc: number;
  /**
   * Venue-quoted NGN per 1 USDC AFTER venue spread/trading fee, exactly
   * as shown to the seller at quote time. Null = venue has not quoted;
   * the UI must then show "quote unavailable", never an estimate
   * dressed as exact net (§5.5, §7A kill criterion).
   */
  quotedNgnPerUsdc: number | null;
  /** Flat NGN withdrawal fee to bank/OPay, e.g. Busha published ₦107.50. */
  withdrawalFeeNgn: number;
  /** Government stamp duty if applicable at this amount, else 0. */
  stampDutyNgn: number;
  /** Any other itemised cost in NGN (0 if none). HouseRules fee is always 0. */
  otherCostsNgn: number;
  quoteExpiresAtMs: number;
  nowMs: number;
}

export type ExitQuote =
  | { ok: false; reason: string }
  | {
      ok: true;
      grossUsdc: number;
      grossNgn: number;
      totalCostsNgn: number;
      /** THE number shown big before confirm: exactly what lands, if quote honoured. */
      exactNetNgn: number;
      /** all-in cost as % of gross NGN — for honest comparison, not a HouseRules fee */
      allInCostPct: number;
      houseRulesFeeNgn: 0;
      expiresAtMs: number;
    };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeExactNet(input: ExitQuoteInput): ExitQuote {
  if (!(input.grossUsdc > 0)) return { ok: false, reason: "Nothing to withdraw yet." };
  if (input.quotedNgnPerUsdc === null || !(input.quotedNgnPerUsdc > 0)) {
    return {
      ok: false,
      reason: "No live quote from the exit venue yet. We will not guess your exact amount.",
    };
  }
  if (input.nowMs > input.quoteExpiresAtMs) {
    return { ok: false, reason: "That quote expired. Get a fresh quote before confirming." };
  }
  for (const [name, v] of [
    ["withdrawalFeeNgn", input.withdrawalFeeNgn],
    ["stampDutyNgn", input.stampDutyNgn],
    ["otherCostsNgn", input.otherCostsNgn],
  ] as const) {
    if (!(v >= 0)) return { ok: false, reason: `Invalid ${name}.` };
  }
  const grossNgn = round2(input.grossUsdc * input.quotedNgnPerUsdc);
  const totalCostsNgn = round2(input.withdrawalFeeNgn + input.stampDutyNgn + input.otherCostsNgn);
  const exactNetNgn = round2(grossNgn - totalCostsNgn);
  if (exactNetNgn <= 0) {
    return {
      ok: false,
      reason: "Fees would take this whole amount. Keep accumulating, or send to your own wallet instead.",
    };
  }
  return {
    ok: true,
    grossUsdc: input.grossUsdc,
    grossNgn,
    totalCostsNgn,
    exactNetNgn,
    allInCostPct: round2((totalCostsNgn / grossNgn) * 100),
    houseRulesFeeNgn: 0,
    expiresAtMs: input.quoteExpiresAtMs,
  };
}

/**
 * Below-threshold honesty (§5.5): flat fees strand small balances on
 * every checked platform. UI uses this to label "accumulate first"
 * instead of hiding the maths. Threshold is a product label, not a
 * venue minimum (venue minimums are LIVE-UNVERIFIED, EXIT-QUOTE.md).
 */
export function exitGuidance(balanceNgnEquivalent: number): "accumulate" | "quote-ok" {
  return balanceNgnEquivalent < 10_000 ? "accumulate" : "quote-ok";
}
