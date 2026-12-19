# Proof page — mainnet readiness audit (2026-12-19, main fb083ce)

Verdict: **not mainnet-ready as-is.** The proof stack is honestly
built for testnet and hard-codes that in four places. A mainnet
tester row inserted today would be rejected or mislabelled. Fixes
below are code changes for the mainnet build slice; this doc is the
spec and the acceptance test. No mainnet deploy or spend here.

## Verified live state (2026-12-19 ~09:36 WAT)

`GET /api/proof`: storeMode database, network testnet, 7 recorded
rows (2 payments, 5 recorded refusals incl. server-decoded 4108 and
3221, 3 reason-unknown backfills labelled as such), 0 simulated,
0 seller exits. Explorer links point to the testnet explorer.
Labels are honest: hashes prove submission/outcome, not bank credit.

## Blockers (exact locations, read at fb083ce)

1. `src/lib/proof/archive.ts` — schema `network: z.literal("testnet")`,
   `ProofRow.network: "testnet"`, summary/page-data network literal,
   label text "Testnet proof rows…". Mainnet rows cannot validate.
2. `src/lib/stellar/explorer.ts` — testnet-only base URL by design;
   `src/lib/demo-data.ts` duplicates a testnet `explorerTxUrl`.
   Mainnet hashes would link to the wrong network (dead/wrong tx).
3. `src/components/proof-board.tsx` — hard-coded "test preview · no
   real money", "test dollars", "No tester results are claimed
   here", archived spike rows always shown. Mainnet tester rows
   would render under testnet labels.
4. Row model has no fields for: seeded-vs-own money disclosure,
   tester pair identity (pseudonymous), repeat-payment grouping,
   seller-exit exact net (gross/fee/net + exit app), subscription
   prepayment. Submission claims need these per row, not in prose.

## Required changes (acceptance criteria)

- Network is a per-row enum (`testnet` | `mainnet`); explorer URL is
  derived from the row's network; a mismatch is impossible by
  construction and covered by a unit test.
- Proof page sections, in order: mainnet tester rows (with date,
  pair label, own/seeded disclosure), seller exits (gross, fee,
  exact net, exit hash), archived testnet evidence labelled testnet,
  example activity last with no receipt. Counts never blend networks.
- Every row keeps proves / does-not-prove text; seller-exit rows
  state that the Stellar hash proves the on-chain leg and the naira
  credit is evidenced separately (receipt), never by the hash alone.
- Reason-unknown refusals stay labelled reason-unknown; only
  server-decoded 4108/3221/3016/3000 rows claim a rule refused.
- API summary reports per-network counts; share card carries network
  + as-of date + link back to /proof.
- Tests: mainnet row validates + public explorer URL; testnet row
  unchanged; simulated row still hashless and uncounted; seeded row
  without amount disclosure rejected.

## Hash-gathering plan for tester days (once unblocked)

Per pair: approved payment, repeat approved payment, unapproved
refusal (4108), over-cap refusal (3221). Per household: pause
refusal, resume, revoke. Per seller: claim balance, exit with exact
net recorded before confirm. Record each hash on /proof the same
day; click every explorer link before the demo is recorded.
