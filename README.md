# HouseRules \u2014 app scaffold (demo / testnet preview)

Family-first delegated spending: only approved sellers, under a rolling cap,
revocable instantly, with public proof. **This scaffold is a labelled demo:
figures are examples, no real money moved, and simulated refusals have no hash.**

## Run (zero secrets for the demo UI)

```bash
node --version   # engines: Node 24.x; .nvmrc pins 24.24.0
npx -y pnpm@12.29.0 install --frozen-lockfile
npx -y pnpm@12.29.0 dev
```

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`
(use `npx -y pnpm@12.29.0 <cmd>` where pnpm is not installed).

Note: scaffold was built on Node 24.22.1; `.nvmrc` / handoff pin is 24.24.0.

## Routes

`/` home + pricing (\u20A61,500 family / \u20A65,000 business, payer pays, no
percentage fee) \u00b7 `/payer` + `/payer/rules` \u00b7 `/spender` + `/spender/pay`
(approved / unapproved / over-cap / paused states) \u00b7 `/seller/claim` +
`/seller/exit` (exact net: \u20A610,000 \u2212 \u20A6200 = \u20A69,800 mock) \u00b7
`/proof` honest receipt \u00b7 `/demo` simulated judge flow.

## Honest labels

Claim balance is dollars in the seller's on-chain claim address, not naira in
a bank/OPay account. Partner bank/OPay payout is pending KYB and is not live
in this scaffold. Seller exit conversion is quoted exact-net before confirm
and proven only where a completed exit row is shown; the seller bears the
exit fee and HouseRules adds none. The custom `recipient_guard` policy and
`smart-account-kit` are unaudited; OpenZeppelin library differential audits
do not cover them. Passkey support varies by phone; spender device-key plus
PIN fallback is part of the product. Biller value lands on the named
reference through a third-party VTU balance, labelled per row. Tester money
is testers' own unless a row discloses seeded pilot funds with amount.
Subscription willingness is claimed only where a prepayment row exists.
Prior ideation, research, and the visual mockup predate the build; only
submission-period build work is presented for scoring. Payment amounts and
destinations are public on-chain.

## Phase 1 core

Core domain, fee-only relayer + proof/alert APIs, and wired mobile UI are
in; see `docs/PHASE1-CORE.md`. Testnet spike evidence (approved /
unapproved-refused / over-cap-refused hashes, bypass suite) is archived
in `docs/SPIKE-EVIDENCE.md` and `docs/USDC-BYPASS-EVIDENCE.md`.

## UNVERIFIED

Real-phone passkey/device-key enrolment, production domain freeze,
roster/dignity/price gate, live exact-net seller bank/OPay exit, CCTP
funding, VTpass biller leg, DB-backed stores, tester proof, willingness
to pay, mainnet dust. Testnet only; no tester money until the gate
closes. No secrets and no workflow files in this repo.

## Roadmap

Spike gate (testnet passkey + policy rejection) \u2192 core payment/refusal/revoke
\u2192 seller claim + proven exit \u2192 tester proof \u2192 judge demo + proof bundle
\u2192 informal-seller partner phase two.

## Licence

To be added by the project owner before submission.
