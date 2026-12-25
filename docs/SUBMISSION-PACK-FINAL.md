# HouseRules — submission pack (final draft, fill brackets on the day)

Stellar Hacks: Full Orbit. Deadline 29 Dec 2026 21:00 WAT; internal
target 15:00 WAT. Judging: Working product 30 / Innovation 25 /
Market fit 25 / Code quality 20. Applicant name on every field:
**Okenwa Kenneth Nonso** (short form Kenneth Nonso). No other name.
Refresh every bracketed figure from the live app/proof page on
submission day; live figures may differ from this pack and the demo.

## Paste-ready fields (short, literal)

**Project name + one-line pitch**
HouseRules — No cash, no accusation: a payer gives a family member
spending power that can only pay approved sellers, under a cap,
revocable instantly, with public proof for every payment and refusal.

**Problem**
Money sent home for household spending arrives as cash or an
unrestricted transfer. The payer cannot limit it to approved sellers
under a cap without trusting blindly or interrogating receipts, and
the spender carries cash and suspicion.

**Who it is for**
A payer abroad or across town, a trusted family spender at home, and
the sellers they already use. Family first; household staff and SME
runners follow on the same ruled account.

**How it works**
The payer owns a Stellar smart account, approves sellers and sets a
cap. The spender is a delegate who can only pay approved sellers
within the cap. Unapproved, over-cap and paused payments are refused
by the account itself as submitted failed transactions — fee charged,
balances unchanged — so refusals leave the same public proof as
payments. Pause is instant; revoke removes the spender.

**What is live**
Live app: https://houserules-pay.vercel.app — guided example at
/demo, real household flow at /testnet, public proof at /proof.
[ON THE DAY: state network honestly — testnet rows and mainnet tester
rows listed separately, with counts and dates. Never blend them.]

**On-chain proof**
Proof page: https://houserules-pay.vercel.app/proof
[ON THE DAY: N mainnet tester rows — approved payments, unapproved
refusal (4108), over-cap refusal (3221), pause/revoke, repeat
payments — each hash linking to the public-network explorer; plus
the archived testnet evidence, labelled testnet.] A hash proves
on-chain movement or rule enforcement. It does not prove naira
landed in a bank/OPay account, goods changed hands, distinct real
people, or willingness to pay. Example activity has no public
receipt and is never counted as proof.

**Seller cash-out**
A seller's balance is dollars in their own on-chain claim address,
not naira in a bank. The recommended exit is Blink, a simple-KYC
withdrawal app: the seller completes Blink's own setup inside Blink
and withdraws to their bank/OPay account, seeing the exact net
before confirming and bearing their own cash-out fee; HouseRules
adds none. [ON THE DAY: cite the recorded HouseRules seller exit
hash + exact net received, or state plainly it is still pending.]
Partner bank/OPay payout inside the app is pending KYB, not live.

**Revenue**
Payer subscription only: ₦1,500/month family, ₦5,000/month business
anchors. No percentage or per-payment fee, from anyone.
[ON THE DAY: willingness evidence — prepaid rows only; if none,
say willingness to pay is UNVERIFIED.]

**Testers**
[ON THE DAY: number of real payer/spender pairs and sellers, repeat
payments per pair, and per-row disclosure of testers' own money vs
any seeded pilot funds with amount. No tester is recruited on an
example net figure.]

**Demo video**
[LINK + measured duration.] Muted-readable captions, live app,
example actions captioned as examples with no public receipt.

**Run it yourself (zero secrets)**
Node 24.x, then `npx -y pnpm@12.29.0 install --frozen-lockfile` and
`npx -y pnpm@12.29.0 dev`; open /demo then /proof. Checks:
`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
[ON THE DAY: fresh-clone result + commit + CI/manual log link.]

**Honest limits**
Custom recipient-guard policy and smart-account-kit are unaudited.
Passkey support varies by phone; device-key + PIN fallback is part
of the product. Payment amounts and destinations are public
on-chain. Prior ideation/research predate the build; only
submission-period work is presented for scoring.
[ON THE DAY: list anything still mocked, gated or UNVERIFIED —
biller leg, CCTP funding leg, partner payout — in one line each.]

**Roadmap**
Informal-seller instant naira via a licensed partner; household
staff and SME runner plans on the same ruled account; measured
funding leg into the ruled account.

## Pre-submit checklist (all must be true, not assumed)

- [ ] Every bracket above replaced with a live-verified figure/date.
- [ ] Every proof hash clicked through to the correct-network explorer.
- [ ] Numbers identical across README, demo, form and live app.
- [ ] Fresh-clone real run recorded on the exact submission commit.
- [ ] Tracked tree: no agent instruction files, internal notes, secrets
      (state whether the scan covered history or only the tree).
- [ ] Demo downloadable, frame-checked, duration measured.
- [ ] Applicant name reads Okenwa Kenneth Nonso everywhere.
- [ ] Submitted by Kenneth Nonso himself, before 15:00 WAT internal target.
