# HouseRules demo — final script + shot list (mainnet tester cut)

Target ~2:30, muted-readable captions, no chapter labels, live app
only (never claim a local recording was production). Hierarchy:
HouseRules → "No cash, no accusation" → mechanism. Problem first,
product second. Every figure on screen is either a real recorded
row (hash shown) or captioned "example — no public receipt".

## Script

| Time | Screen | Caption / narration |
|---|---|---|
| 0:00 | Home | "Money sent home becomes cash — and cash becomes suspicion. HouseRules puts the agreement in the account." |
| 0:15 | Payer rules | "The payer approves sellers and sets a cap. A new seller waits 24 hours, with a ₦1,000 first-payment cap." |
| 0:40 | Spender pays approved seller | "Seller, amount, PIN, sign. Approved and under the cap: paid, with a public receipt." |
| 1:00 | Unapproved seller | "Not on the list? The account itself refuses. Fee charged, balances unchanged — and the refusal has a receipt too." |
| 1:20 | Over cap | "Over the cap, same answer. Not a person, not a promise — the rule." |
| 1:40 | Pause / revoke | "One tap pauses the spender. Revoke removes them. Unused money stays the payer's." |
| 1:55 | Seller balance + exit | "The seller holds dollars they control — not naira in a bank yet. Cash-out shows the exact net before they confirm; they bear their own fee, HouseRules adds none." |
| 2:15 | Proof page | "Every recorded payment and refusal is checkable by anyone. A receipt proves the rules held — not that naira landed in a bank." |
| 2:30 | Pricing / close | "₦1,500 a month for family, paid by the payer. No percentage fee, ever. HouseRules — no cash, no accusation." |

Rules for the cut: refusal shots use recorded submitted-failure
hashes where they exist (4108 unapproved, 3221 over-cap); any
simulated refusal is captioned hashless. Tester rows are labelled
with network and date; testnet and mainnet rows never blend.
Seeded pilot funds, if any appear, are disclosed on screen.

## Shot list (in order)

1. [ ] Hook: cash handed over, no record. Problem caption first.
2. [ ] Payer home: balance, spender, cap, approved sellers, pause.
3. [ ] Set rules: cap, seller approval, plain-language confirm.
4. [ ] Approved payment: seller → amount → PIN → sign → receipt + hash.
5. [ ] Unapproved payment: refusal, "no money left", refusal hash.
6. [ ] Over-cap payment: refusal with cap shown, refusal hash.
7. [ ] Pause, refused payment while paused, resume; revoke mentioned.
8. [ ] Seller claim balance → exact-net exit screen (fee + net shown,
       seller bears fee; exit app is the seller's own simple-KYC app).
9. [ ] Proof page: mainnet rows first, explorer opens, proves /
       does-not-prove labels readable muted.
10. [ ] Pricing ₦1,500 family / ₦5,000 business; family-first close.

## Quality gate before calling it the cut

- [ ] Frame-scan every transition: no white/blank flashes.
- [ ] Captions readable muted at phone width; no chapter labels.
- [ ] Duration measured and reported; pacing holds, no silence pad.
- [ ] File actually downloadable by Kenneth Nonso (direct link if needed).
- [ ] Numbers match README, submission pack and live app, with as-of date.
- [ ] Kenneth Nonso approves the exact cut before it is linked anywhere.
