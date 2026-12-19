# HouseRules gate checklist (16 Dec evening)

Testnet only. No deploy, mainnet, or tester money until every blocker
below is closed with evidence or Austin explicitly accepts the labelled
risk in writing. Open items stay **UNVERIFIED** — never a pass.

## Blockers (all must close)

- [ ] Roster floor: names available (Austin, 2026-12-19); commit
      4 family pairs + 2 sellers, dignity check, phone/Android/
      browser per person in the private roster
      (`docs/ROSTER-TRACKER.md`; no personal data in this repo).
      Remaining days are tester testing + hash gathering.
- [x] Production domain frozen 2026-12-15:
      `https://houserules-pay.vercel.app` (`docs/DOMAIN-FREEZE.md`).
      Remaining: Austin sets `NEXT_PUBLIC_APP_URL` to that exact
      origin in Vercel + redeploys (share-card metadata pointed
      elsewhere when checked); no tester enrolment until re-verified.
- [ ] Real-phone passkey + device-key proof on the lowest-end roster
      phone, WhatsApp → Chrome handoff included
      (`docs/REAL-PHONE-PASSKEY-TEST.md` script, results recorded).
      Partial 2026-12-16: payer passkey enrol/sign + PIN fallback
      (weak/wrong PIN refused) PASS on one real phone, model unknown;
      lowest-end status + WhatsApp handoff still UNVERIFIED.
- [x] Interim exact-net exit route recorded: Blink, 2026-12-10,
      9 Stellar USDC → ₦13,015.97 OPay, fees ₦187.03, hash
      `da7873f7e903f8f5156694fd01eae3ff3fae5129e2499a4d3c39e211a0a5b2f2` (`docs/EXIT-QUOTE.md`).
      Palremit pending; Busha fallback
      (`docs/BUSHA-EXIT-REHEARSAL.md`).
- [ ] One HouseRules seller cash-out recorded through recommended
      Blink (seller completes Blink's own setup inside Blink; not a
      HouseRules step or gate); until then no ₦9,800 recruitment
      claim — exact net shown before confirm, seller bears the fee.
- [x] Sponsored seller claim at 0 XLM proven on testnet 2026-12-19
      (sandwich hash `1f2bdae5…c47636`); platform-principal SAC
      attempt FAILED on-chain (`3bd70fd5…04480`), classic attempts
      tx_bad_auth. Real-phone seller timing still to record in
      tester rounds (`docs/LOWEST-END-PHONE-TEST.md`).
- [x] Fresh-clone zero-secret real run PASS 2026-12-19 on main
      `fb083ce`: 11/11 steps, 129s (`docs/FRESH-CLONE.md`).
      Re-run on submission commit.
- [x] Contract TTL extended 2026-12-19: guard/spending/account
      instance+code live until ledger 7329274 (~58 days), hash
      `d5e95de4ace6616831020110fd60652889bb2498a04456f2fed0a7625deb202d`
      (`scripts/extend-ttl.mjs`). Was ~3.2 days from expiry.
- [ ] Price gate: at least 2 payers call ₦1,500/month fair
      (willingness UNVERIFIED until prepaid).

## Kill criteria (any one stops the build for Austin reassessment)

- [ ] Any bypass succeeds.
- [ ] Allowlist admin needs platform discretion.
- [ ] Rejection not judge-verifiable by hash/explorer.
- [ ] Client cannot sign the spender rule on roster phones.
- [ ] Seller setup over ~1 minute.
- [ ] Roster below floor (4 pairs + 2 sellers).
- [ ] Exact-net exit unquotable while sellers recruited on bank payout.

## Gate outcome record

| Field | Value |
|---|---|
| Date/time (WAT) | |
| Commit | |
| Blockers closed (evidence links) | |
| Blockers open (UNVERIFIED) | |
| Kill criteria triggered | none / list |
| Austin decision | proceed / pause / cut scope (list cuts) |
