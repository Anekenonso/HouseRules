# Lowest-end phone + WhatsApp handoff test — ready to run

Roster names are already available (Austin, 2026-12-19). This is the
exact script for the lowest-end roster phone; record results in the
private roster, summary only here. Test network, no real money.
Origin must be https://houserules-pay.vercel.app — never a preview URL.

## Before touching the phone

- [ ] Phone model / Android version / Chrome version recorded.
- [ ] Mobile data on (not only Wi-Fi); screen recording on, no PINs
      on camera.
- [ ] Invite links ready: spender + seller (single-use, from payer).
- [ ] Timer ready. Seller setup target ~30s, hard limit ~60s.

## Script (in order, unaided first — help only after a stuck point)

1. [ ] Open spender invite from WhatsApp. Webview detected → Chrome
       handoff succeeds; same frozen origin after handoff. Taps+secs.
2. [ ] Spender enrols: passkey if offered, else PIN. Banner confirms.
       Wrong PIN refused with plain message.
3. [ ] Open seller invite from WhatsApp → Chrome handoff again.
4. [ ] Seller sets PIN, taps join. Sponsored claim created (0 XLM),
       ready-to-receive state shown. Wall-clock link-tap → ready.
5. [ ] Payer approves seller, activates household (if not already).
6. [ ] Spender pays approved seller small amount. Success receipt +
       hash; seller balance updates; explorer opens on the phone.
7. [ ] Spender records unapproved refusal; plain reason, balances
       unchanged, receipt hash shown.
8. [ ] Spender records over-cap refusal; same checks.
9. [ ] Payer pauses; spender payment refused. Payer resumes.
10. [ ] Kill app mid-payment, reopen: no double-pay, state clear.
11. [ ] Airplane mode during confirm: clear pending/refused state,
        retry does not double-pay.
12. [ ] Seller teach-back: "where is your money, how do you get
        naira, what does it cost?" in their own words.
13. [ ] Accept-again answer recorded; would they install anything?
        (Must be no.)

## Pass / kill

Pass: enrolments complete unaided-or-light-touch, seller setup
≤~60s, seller holds 0 XLM, receipts check out on the phone,
teach-back correct on claim-vs-bank. Kill/downgrade: handoff fails,
setup >~1 minute, seller must install a wallet/gateway, or any
double-pay — stop, report, Austin decides.

## Results (fill at test time)

| Step | Phone | Pass/fail | Time | Notes / evidence |
|---|---|---|---|---|
| 1–13 | record | UNVERIFIED | — | Not yet run on lowest-end roster phone |
