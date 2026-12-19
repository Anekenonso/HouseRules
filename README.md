<p align="center">
  <img src="public/logo.svg" alt="HouseRules logo" width="112" height="112" />
</p>

# HouseRules

> **No cash, no accusation.**
>
> A payer gives a family member spending power that can only pay
> approved sellers, under a cap, revocable instantly — with public
> proof for every payment and refusal.

**Live app:** https://houserules-pay.vercel.app ·
[Open your household](https://houserules-pay.vercel.app/testnet) ·
[Proof](https://houserules-pay.vercel.app/proof) ·
[About](https://houserules-pay.vercel.app/about) ·
[Guided example](https://houserules-pay.vercel.app/demo) (clearly
separated; no real money)

**What:** delegated household spending with the rules enforced by the
account itself. **Who:** a payer abroad or across town, a trusted
family spender at home, and the sellers they already use. **How:**
the payer approves sellers and sets a cap; the spender pays within
those rules; approved and submitted refused payments leave checkable
proof.

## The problem

When someone abroad or across town pays for the household, money usually
travels as cash or an unrestricted transfer. The payer cannot say "this
is for food from these sellers, up to this amount today" without either
trusting blindly or interrogating receipts afterwards. The spender, in
turn, carries cash and suspicion. HouseRules moves the agreement into
the account: the payer sets approved sellers and a cap once, the
spender pays within those rules, and both sides see the same record.

Family first; household staff and SME runners follow on the same ruled
account.

## Pricing — who pays what

The payer pays a monthly subscription: **₦1,500/month family,
₦5,000/month business**. That subscription is how HouseRules earns.
There is no percentage or per-payment fee, from anyone; the spender is
free and the seller pays no monthly fee.

The seller bears the Blink exit fee when they cash out, and
HouseRules adds none; the exact net they receive is shown before they
confirm. We only recommend simple-KYC withdrawal apps — the seller
does their own setup and KYC inside that app. Money waiting for a
seller is dollars in their HouseRules balance, not naira in a bank or
OPay account until they cash out.

## Status today — plainly marked

HouseRules is a **test preview today: no real money has moved through
the live app yet.** The household flow (passkey/PIN enrol, invites,
seller readiness, deploy + fund, approved payments, recorded
unapproved/over-cap refusals, pause/resume/revoke) was proven end to
end on a real phone on 2026-12-16, with 7 proof rows on `/proof`,
using test value. Real-money wording in the app is gated on the
mainnet environment (`NEXT_PUBLIC_STELLAR_NETWORK="public"`, set only
as part of the mainnet migration once mainnet is actually live — see
`src/lib/network-labels.ts`); until then every label says test
preview, and archived test receipts keep their test labels forever.

The interim seller-exit route is Blink: a completed exit on
2026-12-10 took 9 Stellar USDC to ₦13,015.97 in OPay (fees ₦187.03;
hash `da7873f7e903f8f5156694fd01eae3ff3fae5129e2499a4d3c39e211a0a5b2f2`).
That proves the route for Austin's own USDC, not yet a HouseRules
seller cash-out. See Honest labels and UNVERIFIED.

**Frozen production origin (2026-12-15, before tester enrolment):**
https://houserules-pay.vercel.app — passkey RP ID
`houserules-pay.vercel.app`. Preview deployment URLs must never enrol
real testers.

## See it in 60 seconds (zero secrets)

Open the [household](https://houserules-pay.vercel.app/testnet), then
[proof](https://houserules-pay.vercel.app/proof), then
[about](https://houserules-pay.vercel.app/about). The
[guided example](https://houserules-pay.vercel.app/demo) is a separate
walkthrough with example figures and no public receipts. No account,
no keys, no wallet needed to look.

Locally:

```bash
node --version   # engines: Node 24.x; .nvmrc pins 24.24.0
npx -y pnpm@12.29.0 install --frozen-lockfile
npx -y pnpm@12.29.0 dev
```

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`
(use `npx -y pnpm@12.29.0 <cmd>` where pnpm is not installed).
Fresh-clone criteria: `docs/FRESH-CLONE.md`. Demo video script:
`docs/DEMO-SCRIPT.md`. Deployment runbook: `docs/DEPLOYMENT.md`.

Note: the scaffold was built on Node 24.22.1; `.nvmrc` pins 24.24.0.

## Evidence (archived test receipts)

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

Bypass attempts (approve, transfer_from, burn, second token, muxed
mismatch, spender admin attempts, expired-auth replay) were also
submitted and refused on-chain; see `docs/USDC-BYPASS-EVIDENCE.md`.
Guided-example refusals have no public receipt and are never pitched
as rejection proof.

## Routes

`/` home + pricing · `/testnet` household + invite flow ·
`/about` one-line pitch, what/who/how, rules, proof limits, roadmap ·
`/proof` receipts first + share card · `/demo` guided example
(separate surface; example figures only, badged as such, as are the
`/payer`, `/spender` and `/seller` example screens it links to).

APIs: `/api/testnet/*` household/invite/activate/payment/admin/
seller-trustline flow (`docs/TESTNET-REAL-FLOW.md`),
`POST /api/relayer` (fee-only, pre-signed envelopes, idempotent),
`GET /api/proof` (public), `POST /api/proof` and `POST /api/alerts`
(Bearer `API_WRITE_TOKEN` required in production). Stores are
DB-backed when `DATABASE_URL` is set (`storeMode: "database"`),
otherwise labelled in-memory example stores.

## How it works

```mermaid
flowchart LR
  Payer -- sets rules --> Account[Ruled smart account]
  Spender -- pays within rules --> Account
  Account -- approved + under cap --> Seller[Seller balance]
  Account -- unapproved / over cap / paused --> Refused[Submitted failure, fee charged, balances unchanged]
  Account --> Proof[Public proof rows with hashes]
  Seller -- cash out via Blink, exact net shown --> Exit[Bank / OPay, seller bears exit fee]
```

- **Contracts** (`contracts/`): OpenZeppelin smart account — payer sole
  owner, spender delegate on a `CallContract(token)` context rule with
  a stock spending-limit policy plus a custom `recipient_guard`
  approved-seller policy (payer-only admin). Pause removes the spender
  signer; revoke removes the context rule.
- **Core** (`src/lib/core/`): household state machine, payment intents
  with idempotency, proof validation, seller ledger
  (`houseRulesFeeKobo: 0` on every exit).
- **Relayer** (`src/lib/stellar/relayer.ts`): pays fees only, submits
  pre-signed envelopes, cannot move principal or alter signed auth,
  never double-pays on retry.
- **Proof** (`src/lib/proof/`): recorded rows require a real 64-hex
  hash; example rows must have `txHash: null` and are excluded from
  the recorded count. Every row states what it proves and does not.
- **Auth**: passkey enrolment/signing with device-key plus PIN
  fallback, ready for real-phone testing under the frozen origin
  (`docs/REAL-PHONE-PASSKEY-TEST.md`).
- **Labels** (`src/lib/network-labels.ts`): one fail-safe gate for
  test-preview vs real-money wording; only
  `NEXT_PUBLIC_STELLAR_NETWORK="public"` flips it, at mainnet
  migration.

## Repository map

`src/app/` routes and APIs · `src/components/` shared UI ·
`src/lib/core/` domain rules · `src/lib/stellar/` signing and relayer ·
`src/lib/proof/` proof archive · `src/lib/db/` DB-backed stores ·
`contracts/` Soroban policies and ruled account · `docs/` evidence,
gate status, deployment, brand, demo and submission runbooks · `tests/` unit
tests. Commits are atomic per step so a problem can be traced to the
change that introduced it.

## Honest labels

Money waiting for a seller is dollars in their HouseRules balance,
not naira in a bank/OPay account. Partner bank/OPay payout is pending
KYB and is not live in the app. Interim exit route: Blink, proven
2026-12-10 (9 Stellar USDC → ₦13,015.97 OPay, platform fee ₦132.03 +
transfer fee ₦55.00 = ₦187.03, hash `da7873f7e903f8f5156694fd01eae3ff3fae5129e2499a4d3c39e211a0a5b2f2`).
Palremit stays pending until Austin's account issue is sorted; Busha
is the fallback. Blink is the recommended withdrawal app: the seller
completes Blink's own simple-KYC setup inside Blink and withdraws
direct to their bank/OPay account; that setup is Blink's, not a
HouseRules step or gate. Recommendation rule: only recommend a
withdrawal app whose KYC is simple — never a hard-KYC app; the seller
does their own KYC in that app. Seller exit conversion is quoted
exact-net before confirm; the seller bears the Blink exit fee and
HouseRules adds none. The custom `recipient_guard` policy and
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

Roster/dignity/price gate, a HouseRules seller cash-out through
recommended Blink (route itself proven 2026-12-10; Palremit
pending, Busha fallback), CCTP measured transfer, VTpass
account/float/KYC, tester proof with repeat payments, willingness to
pay, mainnet. Database mode, relayer configuration, migrations and
the full real-phone household sequence were live-verified 2026-12-16.
No mainnet or tester money until the gate closes
(`docs/GATE-STATUS.md`, `docs/DEPLOYMENT.md`). No secrets, no agent
instruction files, and no workflow files in this repo. Brand and name
checks: `docs/BRAND.md`.

## Roadmap

Spike gate (policy rejection — done, evidence archived) → core
payment/refusal/revoke (done) → deployment readiness: DB-backed
stores, write auth, judge path (done) → live origin frozen (done) →
household flow proven on a real phone (done, 2026-12-16) → gate:
roster → seller balance + proven exit → tester proof with repeat
payments → mainnet migration (labels flip with the environment) →
demo video + proof bundle → informal-seller partner payout phase two
→ household staff and SME runner plans on the same ruled account.

## Licence

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Okenwa Kenneth Nonso.
