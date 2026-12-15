# HouseRules — family spending with the rules in the account

HouseRules gives a family member, househelp, driver, or staff member
spending power with the rules built into the account itself — only
approved sellers, under a cap, revocable instantly — and every
payment, including refused ones, can leave public proof.

Family first; household staff and SME runners follow. The payer pays a
monthly subscription (₦1,500 family / ₦5,000 business anchors). There
is no percentage or per-payment fee, from anyone. A seller bears her
own chosen cash-out fee, with the exact net shown before she confirms.

**Status: Stellar testnet demo. No real money.** Figures in the demo
are examples, simulated refusals have no hash, and nothing here claims
naira landed in a bank/OPay account. See Honest labels and UNVERIFIED.

**Frozen production origin (2026-12-15, before tester enrolment):**
https://houserules-pay.vercel.app — passkey RP ID
`houserules-pay.vercel.app`. Preview deployment URLs must never enrol
real testers.

## Judge path (60 seconds, zero secrets)

```bash
node --version   # engines: Node 24.x; .nvmrc pins 24.24.0
npx -y pnpm@12.29.0 install --frozen-lockfile
npx -y pnpm@12.29.0 dev
```

1. Open `/demo` — guided seven-step walkthrough (payer rules →
   approved pay → unapproved refused → over-cap refused → pause →
   seller claim/exit → proof).
2. Open `/proof` — archived testnet spike hashes (approved
   `58334b71…`, unapproved-refused `56a50de5…`, over-cap-refused
   `f1bb4a70…`) with explorer links, kept separate from this session's
   hashless simulated rows. Share/download the share card from here.
3. Read the evidence: `docs/SPIKE-EVIDENCE.md`,
   `docs/USDC-BYPASS-EVIDENCE.md`, `docs/KIT-SIGNING.md`,
   `docs/GATE-STATUS.md`.
4. Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`
   (use `npx -y pnpm@12.29.0 <cmd>` where pnpm is not installed).
   Fresh-clone criteria: `docs/FRESH-CLONE.md`. Demo video script:
   `docs/DEMO-SCRIPT.md`. Deployment runbook: `docs/DEPLOYMENT.md`.

Note: the scaffold was built on Node 24.22.1; `.nvmrc` pins 24.24.0.

## Routes

`/` home + pricing · `/payer` + `/payer/rules` · `/spender` +
`/spender/pay` (approved / unapproved / over-cap / paused states) ·
`/seller/claim` + `/seller/exit` (exact net shown; ₦10,000 − ₦200 =
₦9,800 is a mock figure, not a live quote) · `/proof` honest receipt +
share card · `/demo` guided judge flow.

APIs (testnet only): `POST /api/relayer` (fee-only, pre-signed
envelopes, idempotent), `GET /api/proof` (public), `POST /api/proof`
and `POST /api/alerts` (Bearer `API_WRITE_TOKEN` required in
production). Stores are DB-backed when `DATABASE_URL` is set
(`storeMode: "database"`), otherwise labelled in-memory demo stores.

## How it works

- **Contracts** (`contracts/`): OpenZeppelin smart account — payer sole
  owner, spender delegate on a `CallContract(token)` context rule with
  a stock spending-limit policy plus a custom `recipient_guard`
  approved-seller policy (payer-only admin). Pause removes the spender
  signer; revoke removes the context rule. Submitted-failure refusals
  are real failed transactions: fee charged, balances unchanged.
- **Core** (`src/lib/core/`): household state machine, payment intents
  with idempotency, proof validation, seller claim ledger
  (`houseRulesFeeKobo: 0` on every exit).
- **Relayer** (`src/lib/stellar/relayer.ts`): pays fees only, submits
  pre-signed envelopes, cannot move principal or alter signed auth,
  never double-pays on retry.
- **Proof** (`src/lib/proof/`): recorded rows require a real 64-hex
  hash; simulated rows must have `txHash: null` and are excluded from
  the recorded count. Every row states what it proves and does not.

## Honest labels

Claim balance is dollars in the seller's on-chain claim address, not
naira in a bank/OPay account. Partner bank/OPay payout is pending KYB
and is not live. Seller exit conversion is quoted exact-net before
confirm and proven only where a completed exit row is shown; the
seller bears the exit fee and HouseRules adds none. The custom
`recipient_guard` policy and `smart-account-kit` are unaudited;
OpenZeppelin library differential audits do not cover them. Passkey
support varies by phone; spender device-key plus PIN fallback is part
of the product. CCTP USDC-in is self-relayed and gated (no live quote
until measured); the VTpass biller leg is gated behind a funded VTU
float and labelled per row. Tester money is testers' own unless a row
discloses seeded pilot funds with amount. Subscription willingness is
claimed only where a prepayment row exists. Prior ideation, research,
and the visual mockup predate the build; only submission-period build
work is presented for scoring. Payment amounts and destinations are
public on-chain.

A hash proves on-chain movement / rule enforcement. It does not prove
naira landed in a bank/OPay account, goods changed hands, distinct
real people, or willingness to pay.

## UNVERIFIED

Real-phone passkey/device-key enrolment under the frozen origin,
roster/dignity/price gate, live exact-net seller bank/OPay exit, CCTP
measured transfer, VTpass account/float/KYC, live Neon migration +
DB-store concurrency (`GET /api/proof` reported
`storeMode: "in_memory_demo"` on 2026-12-15 despite Neon provisioning
— database mode not yet effective), tester proof, willingness to pay,
mainnet dust. Testnet only; no mainnet or tester money until the
gate closes (`docs/GATE-STATUS.md`, `docs/DEPLOYMENT.md`). No secrets,
no agent instruction files, and no workflow files in this repo.

## Roadmap

Spike gate (testnet policy rejection — done, evidence archived) →
core payment/refusal/revoke (done) → deployment readiness: DB-backed
stores, write auth, judge path (this state) → Austin gate: roster,
domain, real-phone proof, exact-net exit → seller claim + proven exit
→ tester proof with repeat payments → judge demo + proof bundle →
informal-seller partner payout phase two → household staff and SME
runner plans on the same ruled account.

## Licence

To be added by the project owner before submission.
