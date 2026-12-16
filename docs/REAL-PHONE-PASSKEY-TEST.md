# Real-phone passkey test script

Run on the lowest-end roster phone first, then one mid-range phone.
Testnet only, no real money. Record every result; a failure is a
finding, not a pass.

## Setup

- [ ] Phone model / Android version / Chrome version recorded.
- [ ] Frozen domain origin loaded over mobile data (not only Wi-Fi).
- [ ] Screen recording on (for evidence; no PINs/secrets on camera).

## Exact taps

Open https://houserules-pay.vercel.app/enrol (or tap **Enrol** in the
bottom nav / **Enrol this phone** on the home screen). Pick the role,
tap **Enrol passkey**, approve fingerprint/PIN, then **Sign test** and
approve again. After each approval a large banner scrolls into view:
green **✓ Passkey enrolled** / **✓ Sign test passed** with timestamp,
truncated credential ID and the next step, or a red **✕ Not done**
banner with the reason. No banner = not confirmed; record it as a
finding. No passkey: set a PIN under **PIN fallback**, tap
**Enrol PIN fallback**, then **Unlock + sign**. Preview origins are
blocked by design and link back to the frozen origin. This surface
proves the phone only — no account deployed, no signer registered
on-chain, no money moved.

## Script (in order)

1. [ ] Open the invite link from WhatsApp. Webview detected and
       handed off to Chrome; same frozen origin after handoff.
2. [ ] Payer enrols passkey (fingerprint/PIN prompt appears once,
       completes without error).
3. [ ] Payer signs a rule change with the passkey; success state
       shows plain-language confirmation.
4. [ ] Spender enrols on their own phone with their own passkey;
       payer never sees or sets the spender credential.
5. [ ] Spender pays an approved seller (testnet); success + receipt.
6. [ ] Spender pays an unapproved seller; refusal with plain reason,
       no money moved.
7. [ ] Device-key + PIN fallback: enrol, lock, unlock with PIN,
       sign once. Wrong PIN refused.
8. [ ] Seller claim link: enrol in ≤ ~1 minute, balance visible,
       seller holds 0 XLM (sponsored).
9. [ ] Kill the app mid-payment, reopen: no double-pay, state clear.
10. [ ] Airplane mode during confirm: clear pending/refused state,
        retry does not double-pay (idempotency).

## Results table

| Step | Phone | Pass/fail | Time | Notes / evidence |
|---|---|---|---|---|
| 2 (payer passkey enrol) | model unknown | PASS | 2026-12-16 10:34:06 WAT | Screenshot: green "Passkey enrolled" banner, Payer role, frozen origin `houserules-pay.vercel.app`, truncated credential ID shown |
| 3 (payer sign test) | model unknown | PASS | 2026-12-16 10:34:36 WAT | Screenshot: green "Sign test passed" banner after fingerprint approval. Device proof only; rule-change signing on-chain not yet tested |
| 7 (PIN fallback) | model unknown | PASS | 2026-12-16 10:34:59–10:35:53 WAT | Screenshots: weak PIN rejected, PIN fallback enrolled 10:35:21, wrong PIN refused 10:35:32, correct PIN "PIN fallback sign passed" 10:35:53 |
| 1, 4–6, 8–10 | model unknown | UNVERIFIED | — | Not run in this session: WhatsApp handoff, spender/seller enrolment, payments, claim, kill/airplane recovery |

Phone model, Android version and Chrome version were not recorded for
the 2026-12-16 run, and whether this was the lowest-end roster phone
is UNVERIFIED. The passkey/PIN mechanism is proven on one real phone;
the lowest-end roster-phone gate item stays open until the roster
phone matrix is recorded and, if this was not the lowest-end phone,
the script is re-run there.

Any step failing on the lowest-end phone = gate blocker until fixed
or the fallback path covers it and is re-tested end to end.
