# HouseRules Phase 1 core (testnet)

Family-first delegated spending: payer sole owner, spender delegate only,
approved sellers + rolling cap + pause/revoke, seller claim balance,
public proof. Subscription ₦1,500 family / ₦5,000 business per month paid
by the payer; no percentage fee anywhere; seller bears her own chosen
cash-out fee, exact net shown before confirm.

## What is built

- `src/lib/core/` — pure household state machine (fund, invite, rules,
  seller cooling + ₦1,000 first-payment cap, pause/revoke/reinstate,
  sweep), payment intents with idempotency keys + dedupe store,
  records/alerts events, proof-row validation (submitted kinds require a
  64-hex hash; simulated rows must have `txHash: null` and are never
  rejection proof), seller claim ledger (credits only with a confirmed
  hash; `houseRulesFeeKobo: 0` on every exit).
- `src/lib/db/schema.ts` — households, members, sellers,
  payment_intents, proof_rows, alerts. Migration required before DB use;
  in-memory stores are single-instance demo guards until DB-backed
  implementations land behind the same interfaces.
- `src/lib/stellar/payment.ts` + `relayer.ts` + `src/app/api/relayer` —
  fee-only relayer. It submits pre-signed envelopes only: Soroban path
  requires tx source = relayer, exactly one token transfer matching the
  declared intent, pre-signed smart-account auth entry; fee-bump path
  requires relayer as fee source and a verifiably pre-signed inner tx.
  Classic ops sourced from the relayer, auth entries addressed to the
  relayer, stranger signatures, fee > 0.5 XLM (calibrated to simulation-assembled testnet max fees; charged fees are lower after resource-fee refund), amount > 100 USDC, and
  missing/expired/>15min time bounds are rejected. The relayer cannot
  move principal or alter signed auth. Idempotency: duplicate key or
  envelope returns the prior result, same key/different envelope is 409,
  ambiguous send outcome is recorded `unknown` and never resubmitted.
  Rate limit + daily demo budget with auto-pause. Unconfigured relayer
  returns labelled 503 and submits nothing. Testnet only, enforced.
- `src/lib/proof/` + `src/app/api/proof` + `src/app/api/alerts` — proof
  archiver validation (recorded rows need a hash; simulated rows are
  hashless and excluded from the recorded count; refusal rows need a
  known code), per-row proves/does-not-prove labels, alert recording
  with optional webhook (codes + hash only, never message/PII).
- UI (`src/components/`, routes `/payer`, `/payer/rules`, `/spender`,
  `/spender/pay`, `/seller/claim`, `/seller/exit`, `/proof`, `/demo`) —
  mobile-first mockup flows with shared demo state: payer fund quote /
  invite / rules / pause-revoke / sweep / live feed; spender
  pick–amount–confirm with approved/refused results; seller claim
  balance + exact-net exit; proof board separating archived testnet
  hashes from hashless simulated rows; guided judge demo.

## Evidence (testnet spike, archived in docs/)

- Approved: `58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6`
- Unapproved refused (4108, submitted failure, fee charged):
  `56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6`
- Over-cap refused (3221, submitted failure, fee charged):
  `f1bb4a7088b18538480fad9169d113aa3d40c0a848c56d26e1816f70020c867e`
- Full bypass + USDC + kit-signing evidence: `docs/SPIKE-EVIDENCE.md`,
  `docs/USDC-BYPASS-EVIDENCE.md`, `docs/KIT-SIGNING.md`.

A hash proves on-chain movement / rule enforcement. It does not prove
naira landed in a bank/OPay account, goods changed hands, distinct real
people, or willingness to pay.

## UNVERIFIED / blockers (Austin gate items)

- Roster (4 family pairs + 2 sellers), phone matrix, dignity check.
- Production domain freeze (passkey RP ID); code refuses tester
  passkey enrolment until frozen. Real-phone passkey/device-key proof.
- Live exact-net seller exit rehearsal (Busha) before any bank-payout
  claim; ₦9,800 demo figure must not be recruited on.
- DB-backed idempotency/proof/alert stores (in-memory = single
  instance only); proof/alerts POST auth before public deployment.
- Mainnet dust rehearsal and any tester money: blocked until gate
  items above close. Testnet only until then.
