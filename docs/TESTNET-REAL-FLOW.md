# Real testnet household flow

Status: implemented on branch `feat/testnet-real-flow`; live use requires
merge, production deploy, and migration `0001_testnet_real_flow.sql`.
Testnet only. No mainnet and no tester money in this flow.

## What is real

- `/testnet` is separate from the simulated demo. It creates a household
  in Neon, enrols the payer as an External passkey or PIN Ed25519 signer,
  and issues single-use spender/seller invites.
- Invite tokens travel in the URL fragment, expire after 72 hours, and
  only SHA-256 hashes are stored. Browser sessions are httpOnly cookies;
  only session-token hashes are stored. One phone can keep payer, spender,
  and seller sessions in a separate httpOnly session jar and switch active
  role without overwriting another role. Pending invite links created by
  the payer are saved on that payer phone for copy-button resending, but
  the token link is never rendered on screen. Accepted, expired, or
  already-joined duplicate invites are pruned from that storage on load.
- If an older browser lost a role cookie when an invite was accepted, that
  role can be recovered from another active session in the same household
  only by signing a short-lived challenge with the role's enrolled passkey
  or PIN device key. Switching alone never mints another actor's session.
- Seller invite acceptance requires a PIN device key. Its public key
  derives the classic claim G address; the sponsor creates that account
  with testnet XLM. The seller later signs her own USDC trustline.
- Activation deploys the HouseRules ruled smart account with payer owner,
  spender delegate, testnet USDC SAC, spending-limit policy,
  `recipient_guard`, cap, and enrolled approved sellers. The sponsor
  funds it with 10 testnet USDC.
- Spender payments are signed on the spender phone (passkey assertion or
  PIN Ed25519 signature over the auth digest), submitted through the
  fee-only relayer, and archived as proof DB rows with household id.
- Unapproved and over-cap probes are deliberately submitted failed
  transactions. Their hashes are recorded-refusal proof. Simulated
  refusals in the demo remain hashless and are never pitched as proof.
- Payer pause/resume/revoke and seller approve/remove are payer-signed
  admin envelopes. The server validates target/function/auth shape and
  the relayer pays fee only.
- Payment/admin envelopes share a 0.5 XLM per-envelope testnet fee cap.
  Austin's 2026-12-16 payment simulated at 3,251,495 stroops max fee and
  spike envelopes reached 3,692,142, so the former 0.2 XLM cap rejected
  valid simulation output; charged fees were lower because unused
  Soroban resource fee is refunded. The default daily reservation budget
  is 50 testnet XLM because reservations count max fee, not charged fee.

## Austin sequence after merge/deploy

1. Run Drizzle migration against the Neon production branch using the
   direct/unpooled connection string in the terminal only. Never paste
   the database URL, relayer secret, sponsor secret, or API token in chat.
2. Confirm `GET /api/proof` reports `storeMode: "database"` and
   `GET /api/relayer` reports `configured: true`.
3. Open `https://houserules-pay.vercel.app/testnet` in Chrome.
4. Create household as payer, choose cap, enrol passkey or PIN key.
5. Invite spender; send the single-use link. Spender opens in Chrome,
   enrols passkey or PIN key, accepts. For same-phone rehearsal, accepting
   the invite keeps the payer session saved in the role switcher.
6. If the screen is acting as spender, tap **Switch to payer** (or
   **Recover payer** and approve the payer passkey/PIN if that older
   session was overwritten). The next-step card then says **Next: invite a
   seller** and preselects Seller.
7. Invite seller; seller opens in Chrome, enrols PIN key, accepts, then
   signs the USDC trustline from the Seller claim card on `/testnet`
   (seller PIN is entered last, inside that card). Switch back to payer
   for activation and to spender for payment; saved sessions remain,
   pending invite copy buttons remain available to the payer, and any PIN
   typed for the previous role is cleared.
8. Payer taps **Deploy + fund testnet account**. No PIN/fingerprint
   prompt is expected for activation; wait for the green confirmation.
9. Spender pays an approved seller from the payment card in order:
   seller, amount, spender PIN last, then **Sign + pay seller**. The PIN
   clears after signing, so re-enter it before each optional refusal
   check. Payment/refusal success opens a receipt with hash, ruled +
   seller claim balances, and next step. The receipt belongs to the
   spender who just acted, in that page session only: it is not stored,
   and switching role, refreshing, starting a new action, or tapping
   **Dismiss receipt** clears it, so one role never sees another role's
   confirmation. Pause/resume/revoke confirmations likewise show to
   the payer only and clear the same way. Check each hash on the
   explorer and proof row in DB/API.
10. Payer pauses, spender attempts payment if desired, payer resumes,
   then revoke only when ready to end that spender rule.

## Backfilling missing refusal proof rows

Submitted refusals whose reason failed to decode used to lose their
proof row silently. The payment route now archives them with
`refusalCode: null` (reason unknown) and reports `proofArchived` /
`proofIssues`; the receipt only claims "archived" when the server
confirmed it. Rows already lost are recovered from `payment_intents`
with `scripts/backfill-refusal-proof.mjs`: dry-run by default,
idempotent (`ON CONFLICT DO NOTHING`, already-archived hashes
excluded), and each hash is re-verified FAILED on-chain with its
envelope decoded to a USDC SAC transfer from the household smart
account before anything is inserted. Only a known refusal code
(4108/3221/3016/3000) decoded from diagnostics is stored; otherwise
`refusal_code` stays null. The expected probe code is never
substituted — the 2026-12-16 unapproved/over-cap hashes
(`03c28102…511d2c`, `af5e5b45…710df6`) in fact failed on a
footprint/storage error (`sceStorage:scecExceededLimit`, accessing
`ContextRuleData` outside the footprint) inside `__check_auth`, before
the recipient guard / spending-limit policy could refuse, so they
backfill as reason-not-decoded and do not prove guard enforcement.
Fixing the probe footprint so the guard/policy actually refuses is a
separate gate item.

Order matters: merge and deploy the archiving fix first (so
`/api/proof` can read back null-code rows), then run the backfill from
the repo root. The database URL goes in the terminal only, never chat:

```bash
pnpm install --frozen-lockfile
printf 'Paste Neon direct/unpooled URL (input hidden): '
read -s DATABASE_URL; echo; export DATABASE_URL
node scripts/backfill-refusal-proof.mjs          # dry-run, no writes
node scripts/backfill-refusal-proof.mjs --apply  # insert missing rows
unset DATABASE_URL
curl -s https://houserules-pay.vercel.app/api/proof | grep -o '"recordedRefusalCount":[0-9]*'
```

Re-running is safe: once archived, a hash no longer appears as a
candidate. A `SKIP` line means that intent failed on-chain
verification and was not inserted; the script exits non-zero if any
candidate was skipped.

## Honest labels

- Testnet USDC is test value, not real money and not tester money.
- Seller claim balance is testnet USDC in her claim address. It does not
  prove naira landed in a bank/OPay account.
- A payment hash proves testnet movement under the account rules. A
  refusal hash proves submission and on-chain refusal. Neither proves
  goods changed hands, distinct real people, or willingness to pay.
- Subscription remains payer monthly only: ₦1,500 family / ₦5,000 SME
  anchors, no percentage/per-payment fee, seller bears her own chosen
  exit cost. Willingness to pay remains UNVERIFIED until prepayment.
- Busha exact-net exit, partner bank/OPay payout, CCTP, VTpass biller,
  mainnet, and tester-money use remain gated/UNVERIFIED.

## Evidence and remaining verification

- External Ed25519 payer/spender signers were exercised against the
  HouseRules WASM on Stellar testnet on 2026-12-16: deploy
  `0493c08e646b749e1dd47da09b622b3e942d7e292970c02c3f1041f0db86a17e`,
  fund `08208ca2e963a94f98de6039b746f11025c1e9f28cdb76177392acb06caf7ebc`,
  spender payment
  `d61f178304f0eb8588f2764447e08fa08db63862e5e212047fddf554a8300f57`.
- External Ed25519 admin signing was exercised on testnet 2026-12-16
  with a throwaway ruled account
  `CDBU4MFIDUFBXNENZPE3G3MVYNWYUTAOFR67FRBTE3KKMEC5GJ6TZMTP`:
  deploy `4fbf93e2559c46e495b111cf4d74745d54d91290526cb869c0056f374f604dc2`,
  pause `c76b583598b75e951b8f1dac92669315371cc7a5ff8fcafc3cee16c4cd291d64`,
  resume `579f1accbe188d7b1105d70ff9a39133aaa7ff971dc4f8b5bb5db07e31ab268c`,
  revoke `407d095f2a465da045bad762d8fa28e3ff0d520e9454e602c7cb7fba226151d6`.
  Wallet mutations use a strict-allowlist AuthPayload signer because the
  generic kit helper refuses account mutations.
- Existing guard/spending-policy/code TTLs were reported near ledger
  6,384,1xx on 2026-12-16; extend TTLs or redeploy policies before the
  tester gate and budget TTL extension for new accounts/policy state.
- WebAuthn verifier payment/admin signing from Austin's phone remains
  UNVERIFIED until he signs a real testnet payment or admin action.
- Full household activation/payment/admin through the deployed UI remains
  UNVERIFIED until migration + Austin's phone sequence above completes.
- Roster light interest was reported 2026-12-16: up to 4 friends can
  test later and 2 sellers are everyday users. Committed pairs, consent,
  phone matrix, amounts, and lowest-end phone remain open gate items.


## Handover UX rules

- The header already names the acting role, so switching roles does not
  add a redundant “Now acting as…” confirmation.
- Next-step guidance is state-aware: invited, paused, revoked, trustline,
  deploy, first payment, and already-paid households get different copy.
  A paused spender is never told to accept an invite, and an active
  household with recorded payments is never told to make the first payment.
- Invite tokens and full seller claim addresses are not displayed.
  Pending invites expose copy buttons only; accepted/expired invites are
  removed from payer-phone storage.
- The unapproved-refusal receipt does not show the controlled test
  destination balance; it is irrelevant to the household.
- Bottom navigation is Home / Household / Proof / Demo. The badge says
  “Testnet · no real money” on the real testnet flow and “Demo · no real
  money” on simulated role pages.
