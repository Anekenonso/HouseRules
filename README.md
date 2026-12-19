<p align="center">
  <img src="public/logo.svg" alt="HouseRules logo" width="112" height="112" />
</p>

# HouseRules

> **No cash, no accusation.**
>
> A payer gives a family member spending power that can only pay
> approved sellers, under a cap, revocable instantly — with public
> proof for every submitted payment and refusal.

**Live app:** https://houserules-pay.vercel.app ·
[Open your household](https://houserules-pay.vercel.app/household) ·
[Proof](https://houserules-pay.vercel.app/proof) ·
[About — what it is, who it is for, and how it works](https://houserules-pay.vercel.app/about)

**What:** delegated household spending with the rules enforced by the
account itself. **Who:** a payer abroad or across town, a trusted
family spender at home, and the sellers they already use. **How:**
the payer approves sellers and sets a cap; the spender pays within
those rules; approved payments and submitted refusals leave checkable
public proof.

## The problem

When someone abroad or across town pays for the household, money usually
travels as cash or an unrestricted transfer. The payer cannot say "this
is for food from these sellers, up to this amount today" without either
trusting blindly or interrogating receipts afterwards. The spender, in
turn, carries cash and suspicion. HouseRules moves the agreement into
the account: the payer sets approved sellers and a cap once, the
spender pays within those rules, and both sides see the same record.

Family first; household staff and SME runners follow on the same ruled
account. The payer pays a monthly subscription (₦1,500 family / ₦5,000
business). There is no percentage or per-payment fee, from anyone. A
seller bears their own chosen cash-out fee, with the exact net shown
before they confirm.

## Why the account itself enforces the rules

A normal app database can only promise the cap and the approved list —
whoever controls the server can change both. In HouseRules the rules
live in the payer's Stellar smart account: the spender is a delegate
signer on a token-only context rule carrying a spending-limit policy
and a custom approved-seller policy. A payment outside the rules is
refused by the account, submitted as a real failed transaction with a
public receipt, and balances do not move. The payer alone can change
sellers, pause, or revoke; the platform relayer pays fees only and
cannot move principal or alter signed authorisation. Sellers receive
into a sponsored claim account they control with their own phone key
and hold 0 XLM; cash-out to naira runs through a recommended
simple-KYC withdrawal app (Blink today), exact net shown before
confirm, seller bears the fee.

## Status

The live deployment runs the complete household flow — passkey/PIN
enrolment, invites, sponsored seller claim, ruled-account deploy and
funding, approved payments, recorded unapproved/over-cap refusals,
pause/resume/revoke — proven end to end on a real phone on
2026-12-16. It currently runs on the Stellar test network with test
USDC, so no real money moves yet. **Mainnet launch is pending founder
approval and funding** (contract deployment, relayer/sponsor funding,
and tester-money caps — see `docs/MAINNET-READINESS.md`); nothing in
this repo claims mainnet is live.

Seller cash-out route: Blink. A completed exit on 2026-12-10 took
9 Stellar USDC to ₦13,015.97 in OPay (fees ₦187.03; hash
`da7873f7e903f8f5156694fd01eae3ff3fae5129e2499a4d3c39e211a0a5b2f2`).
That proves the route; a HouseRules seller cash-out through Blink is
recorded during tester rounds. Palremit is pending, Busha is the
fallback. Only simple-KYC withdrawal apps are ever recommended, and
the seller completes that app's own setup themselves.

**Frozen production origin (2026-12-15):**
https://houserules-pay.vercel.app — passkey RP ID
`houserules-pay.vercel.app`. Preview deployment URLs must never enrol
real testers.

## Run it

Live, no account or keys needed: [home](https://houserules-pay.vercel.app),
then [proof](https://houserules-pay.vercel.app/proof), then
[about](https://houserules-pay.vercel.app/about), then
[your household](https://houserules-pay.vercel.app/household).

Locally, zero secrets:

```bash
git clone https://github.com/Anekenonso/HouseRules.git
cd HouseRules
node --version   # Node 24.x; .nvmrc pins 24.24.0
npx -y pnpm@12.29.0 install --frozen-lockfile
npx -y pnpm@12.29.0 dev
# open http://localhost:3000
```

Checks: `npx -y pnpm@12.29.0 lint`, `typecheck`, `test`, `build`.
Contracts: `cargo test --workspace` (Rust 1.100.1, soroban-sdk
28.0.0, stellar-accounts 0.8.0). Fresh-clone record and criteria:
`docs/FRESH-CLONE.md`.

Environment variables are all optional for the local run. Without
`DATABASE_URL` (or the `HOUSERULES_DB_`-prefixed Neon pair) stores are
in-memory and labelled as such; without `RELAYER_SECRET_KEY` /
`SPONSOR_SECRET_KEY` the household flow cannot submit transactions;
without `API_WRITE_TOKEN`, proof/alert writes are refused in
production. Local `/proof` therefore does not show the production
receipt rows — those live in the production database and are visible
on the live proof page. Secrets belong in the deployment platform
only, never in this repo.

## Evidence

Submitted-failure refusals are real failed transactions: fee charged,
balances unchanged, Horizon-verified. Full set in
`docs/SPIKE-EVIDENCE.md` and `docs/USDC-BYPASS-EVIDENCE.md`.

| Case | Result | Transaction hash |
|---|---|---|
| Approved seller payment | Success | `58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6` |
| Unapproved seller | Refused (4108) | `56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6` |
| Over cap | Refused (3221) | `f1bb4a7088b18538480fad9169d113aa3d40c0a848c56d26e1816f70020c867e` |
| Pay while paused | Refused (3016) | `2b97cbbb360844b37f6242bdae47011df64550586a9e4c30f21e14036631226f` |
| Pay after revoke | Refused (3000) | `c5ea9e6b9420b63493a3795d26786c8706e28ce3e708205427418d81f814df9b` |
| Sponsored seller claim (0 XLM) | Success | `1f2bdae5018a3b578ecc9e03e5c6901e8cfc589278885745226b456bcfc47636` |
| Platform tries to move seller principal | Refused on-chain | `3bd70fd5db19b6b22e968ff5197165b24a32b913b464ba10051104e91ae04480` |

Household proof rows: 4 rule-proving rows (2 approved payments +
server-decoded 4108/3221 refusals) headline the proof page. Three
earlier submitted attempts failed before the guard ran; they are
shown separately as undecided and never counted as rule proof.

Contract IDs (Stellar test network): recipient guard
`CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB`,
spending limit
`CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q`,
USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.

Bypass attempts (approve, transfer_from, burn, second token, muxed
mismatch, spender admin attempts, expired-auth replay) were also
submitted and refused on-chain; see `docs/USDC-BYPASS-EVIDENCE.md`.

## Routes

`/` home + pricing · `/household` household + invite flow ·
`/about` what/who/how, rules, proof limits, roadmap ·
`/proof` receipts first + share card · `/enrol` phone enrolment.
Guided walkthrough surfaces for payer/spender/seller live under
`/payer`, `/spender`, `/seller`, `/demo`.

APIs: `/api/testnet/*` household/invite/activate/payment/admin flow
(`docs/TESTNET-REAL-FLOW.md`), `POST /api/relayer` (fee-only,
pre-signed envelopes, idempotent), `GET /api/proof` (public),
`POST /api/proof` and `POST /api/alerts` (Bearer `API_WRITE_TOKEN`
required in production). Stores are DB-backed when `DATABASE_URL`
is set (`storeMode: "database"`), otherwise labelled in-memory.

## How it works

```mermaid
flowchart LR
  Payer -- sets rules --> Account[Ruled smart account]
  Spender -- pays within rules --> Account
  Account -- approved + under cap --> Seller[Seller claim balance]
  Account -- unapproved / over cap / paused --> Refused[Submitted failure, fee charged, balances unchanged]
  Account --> Proof[Public proof rows with hashes]
  Seller -- cash out, exact net shown --> Exit[Exit route, seller bears fee]
```

- **Contracts** (`contracts/`): OpenZeppelin smart account — payer sole
  owner, spender delegate on a `CallContract(token)` context rule with
  a stock spending-limit policy plus a custom `recipient_guard`
  approved-seller policy (payer-only admin). Pause removes the spender
  signer; revoke removes the context rule.
- **Core** (`src/lib/core/`): household state machine, payment intents
  with idempotency, proof validation, seller claim ledger
  (`houseRulesFeeKobo: 0` on every exit).
- **Seller claim** (`src/lib/seller/`): sponsored 0-XLM claim account
  with USDC trustline in one sandwich transaction, exact-shape
  validated before the sponsor co-signs; platform-principal attempts
  fail on-chain (evidence above).
- **Relayer** (`src/lib/stellar/relayer.ts`): pays fees only, submits
  pre-signed envelopes, cannot move principal or alter signed auth,
  never double-pays on retry.
- **Proof** (`src/lib/proof/`): recorded rows require a real 64-hex
  hash; undecided rows are segregated and excluded from the
  rule-proving count. Every row states what it proves and does not.
- **Auth**: passkey enrolment/signing with device-key plus PIN
  fallback under the frozen origin
  (`docs/REAL-PHONE-PASSKEY-TEST.md`).

## Repository map

`src/app/` routes and APIs · `src/components/` shared UI ·
`src/lib/core/` domain rules · `src/lib/stellar/` signing and relayer ·
`src/lib/seller/` claim + exit · `src/lib/proof/` proof archive ·
`src/lib/db/` DB-backed stores · `contracts/` Soroban policies and
ruled account · `docs/` evidence, gate status, deployment, brand,
demo and submission runbooks · `tests/` unit tests. Commits are
atomic per step so a problem can be traced to the change that
introduced it.

## Honest labels

Claim balance is dollars in the seller's on-chain claim address, not
naira in a bank/OPay account. Partner bank/OPay payout is pending KYB
and is not live in the app; seller cash-out today is the recommended
Blink route above, exact net shown before confirm, seller bears the
fee, HouseRules adds none. The custom `recipient_guard` policy and
`smart-account-kit` are unaudited; OpenZeppelin library differential
audits do not cover them. Passkey support varies by phone; spender
device-key plus PIN fallback is part of the product. CCTP USDC-in is
self-relayed and gated (no live quote until measured); the VTpass
biller leg is gated behind a funded VTU float and labelled per row.
Tester money is testers' own unless a row discloses seeded pilot
funds with amount. Subscription willingness is claimed only where a
prepayment row exists. Prior ideation, research, and the visual
mockup predate the build; only submission-period build work is
presented for scoring. Payment amounts and destinations are public
on-chain.

A hash proves on-chain movement / rule enforcement. It does not prove
naira landed in a bank/OPay account, goods changed hands, distinct
real people, or willingness to pay.

## UNVERIFIED

Tester proof with repeat payments, a HouseRules seller cash-out
through Blink, willingness to pay, price gate, CCTP measured
transfer, VTpass account/float/KYC, mainnet deployment (pending
founder approval and funding — `docs/MAINNET-READINESS.md`).
Database mode, relayer configuration, migrations, sponsored claim,
and the full real-phone household sequence are live-verified. No
secrets, no agent instruction files, and no workflow files in this
repo. Brand and name checks: `docs/BRAND.md`.

## Roadmap

Ruled account + policies (done, evidence archived) → core
payment/refusal/revoke (done) → DB-backed stores, write auth, judge
path (done) → live origin frozen (done) → real household flow on a
real phone (done, 2026-12-16) → sponsored seller claim (done,
2026-12-19) → tester rounds: repeat payments, refusals, seller
cash-out, attestations → demo video + proof bundle → mainnet launch
on founder approval → informal-seller partner payout phase two →
household staff and SME runner plans on the same ruled account.

## Licence

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Okenwa Kenneth Nonso.
