# HouseRules spike gate status (updated 2026-12-19)

Testnet only. No tester money before the gate passes. This doc is the
honest ledger: closed items link evidence, open items stay UNVERIFIED.

## Closed with evidence

- **Recipient guard + spending limit + revoke/pause** — XLM spike,
  `docs/SPIKE-EVIDENCE.md` (approved, unapproved 4108, over-cap 3221,
  pause, revoke; submitted failures, fee charged, balances unchanged).
- **Testnet USDC funding path** — friendbot XLM → trustline → Horizon
  path-payment swap (20 XLM → 46.9180236 USDC), no faucet signup;
  USDC SAC ruled token, core trio re-proven on USDC.
  `docs/USDC-BYPASS-EVIDENCE.md`.
- **Remaining bypass hashes** — approve, transfer_from, burn, second
  token, muxed-ID mismatch, zero amount, spender selects owner rule,
  spender admin attempts (add seller/signer, remove policy, weaker
  rule, raise cap), expired-auth replay included FAILED on-chain.
  All Horizon-verified, balances unchanged. Same doc.
- **Smart-account-kit signing (primitives)** — kit wallet management
  cannot drive the custom ruled account (constructor/WASM-hash/
  passkey-connected managers, proven); kit signing primitives +
  stellar-sdk assembly signed approved payment, two recorded refusals,
  rule add/remove with custom policy on testnet. `docs/KIT-SIGNING.md`,
  `src/lib/stellar/kit-adapter.ts`.
- **Passkey/fallback implementation ready for real-phone test** —
  WebAuthn enrol/sign, webview detection + Chrome handoff, RP-ID
  domain-freeze tripwire, Ed25519 device key + PIN encrypted at rest.
  `src/lib/auth/`, 32/32 standalone tests.
- **Real-phone passkey + PIN fallback (one phone, 2026-12-16)** —
  payer passkey enrol PASS 10:34:06 WAT, sign test PASS 10:34:36,
  weak PIN rejected, PIN fallback enrol PASS 10:35:21, wrong PIN
  refused, PIN unlock+sign PASS 10:35:53; screenshot evidence,
  frozen origin. Phone model/Android/Chrome not recorded and
  lowest-end-roster status UNVERIFIED, so the roster-phone gate
  item below stays open. `docs/REAL-PHONE-PASSKEY-TEST.md`.
- **Sponsored seller claim at 0 XLM (proven 2026-12-19)** — one-tx
  sandwich (begin-sponsoring + create 0 XLM + seller USDC trustline +
  end-sponsoring), seller XLM 0.0000000 before/during/after, sponsor
  carries 3 reserves: hash
  `1f2bdae5018a3b578ecc9e03e5c6901e8cfc589278885745226b456bcfc47636`.
  Seller paid 1 testnet USDC
  (`f511472563508aad7096c80da8b3014b139123f359627738b2985988904fc247`).
  Platform-principal SAC transfer attempt FAILED on-chain
  (`3bd70fd5db19b6b22e968ff5197165b24a32b913b464ba10051104e91ae04480`,
  balances unchanged); classic payment/add-signer/merge/trustline-
  removal attempts rejected tx_bad_auth pre-ledger (no hash exists,
  labelled honestly). Wired into invite accept (prepare → seller PIN
  signs → exact-shape validation → sponsor co-signs).
  `scripts/sponsored-claim-spike.mjs`, `src/lib/seller/sponsored-claim.ts`,
  `docs/SELLER-CLAIM.md`. Real-phone seller enrolment timing still
  UNVERIFIED until tester rounds.
- **Interim exact-net exit route (Blink, proven 2026-12-10)** —
  9 Stellar USDC → ₦13,015.97 OPay; platform fee ₦132.03 + transfer
  fee ₦55.00 = ₦187.03; hash
  `da7873f7e903f8f5156694fd01eae3ff3fae5129e2499a4d3c39e211a0a5b2f2`; receipt screenshots
  reviewed 2026-12-19. Exact net shown before confirm; seller bears
  the fee, HouseRules adds none. Palremit pending until Austin's
  account issue is sorted; Busha is the fallback (NGN withdrawal
  ₦107.50 doc-verified, sell spread/minimums/KYC/memo UNVERIFIED).
  `docs/EXIT-QUOTE.md`. This proves the route for Austin's own USDC,
  not yet a HouseRules seller cash-out. Blink is the recommended
  withdrawal app; the seller completes Blink's own setup inside
  Blink — not a HouseRules step or gate. Only recommend
  withdrawal apps with simple KYC, never hard-KYC apps; seller
  does their own KYC.
- **External Ed25519 signer spike (2026-12-16)** — payer + spender
  External Ed25519 signers deployed/funded/paid through the HouseRules
  WASM on testnet; hashes in `docs/TESTNET-REAL-FLOW.md`. WebAuthn
  payment/admin signing from a real phone remains UNVERIFIED.
- **Database + relayer live (2026-12-16)** — `/api/proof` reported
  `storeMode: "database"` after Neon prefixed-env fix + migration;
  `/api/relayer` reported configured after production redeploy.
- **Roster light interest (2026-12-16)** — Austin reported up to 4
  friends can test later and 2 sellers are everyday users. This is not
  yet committed pairs/consent/phone matrix; gate item stays open.
- **Fresh-clone zero-secret check** — script + criteria shipped
  (`scripts/fresh-clone-check.sh`, `docs/FRESH-CLONE.md`), dry-run
  verified. A real clean-clone pass is still UNVERIFIED until run in
  CI or a clean manual clone; do not claim it before then.

## Still UNVERIFIED (gate blockers if not closed by 16 Dec evening)

1. Passkey enrolment/signing on roster phones incl. lowest-end phone
   (one phone passed 2026-12-16, model unknown — see above),
   WhatsApp → Chrome handoff; Ed25519 WebCrypto support on those phones.
2. Roster: light interest reported; still need 4 family pairs + 2
   sellers committed, consent, phone/Android/browser per person,
   dignity check, amounts. **Austin TODO.**
3. ~~Migration + full deployed `/testnet` household sequence~~ —
   DONE 2026-12-16 on Austin's phone: migrations applied, household
   created, invites, seller trustline, deploy + fund 10 test USDC,
   approved payments, genuine server-decoded 4108/3221 recorded
   refusals, pause/resume/revoke; 7 proof rows.
4. ~~Live exact-net seller exit rehearsal~~ — route proven via Blink
   2026-12-10 (see above). Remaining: one HouseRules seller
   cash-out recorded through recommended Blink before recruiting
   sellers on bank payout (seller does Blink's own setup in Blink;
   HouseRules does not gate it). Palremit pending; Busha fallback.
   **Austin TODO.**
5. Sponsored seller claim at 0 XLM on testnet with a real phone;
   platform-principal attempts failing on-chain.
6. Fresh-clone zero-secret real run (CI/manual) recorded with commit.
7. Conviction/price gate: at least 2 payers call ₦1,500/month fair.

## Kill criteria reminder

Any bypass succeeds; allowlist admin needs platform discretion;
rejection not judge-verifiable; client cannot sign spender rule;
seller setup over ~1 minute; roster below floor; exact-net exit
unquotable while sellers recruited on bank payout. Any one stops the
build for reassessment with Austin — no silent drift.

## Preview check retrigger

- 2026-12-19: Neon preview branches cleared; PR #43 preview redeployed to verify checks after the pre-build deployment failure.
