# HouseRules demo script (testnet, ~2:30)

Brand hierarchy: HouseRules → "No cash, no accusation" → mechanism
(approved sellers, a cap, revocable instantly, public proof).

Muted-readable captions throughout; no chapter labels; every figure on
screen is a labelled example. Example actions are captioned
"example — no public receipt"; only recorded testnet receipts are
shown as proof.

| Time | Screen | Narration / caption |
|---|---|---|
| 0:00 | Home | "You set money aside for someone at home. The rules live in the account: only approved sellers, under a cap, pause anytime." |
| 0:20 | Payer rules | "Add a seller — they wait 24 hours with a ₦1,000 first-payment cap, so a new name can never drain the account." |
| 0:45 | Spender pay (approved) | "Pick, amount, confirm. Approved sellers pay in seconds; the payer sees it instantly." (simulated — no hash) |
| 1:05 | Spender pay (unapproved) | "Try a seller who is not on the list: refused, balances unchanged. On testnet this refusal is a real submitted failure — fee charged, money unmoved." |
| 1:30 | Spender pay (over-cap) | "Over the cap? The account itself says no. Not a person, not a promise — the rule." |
| 1:50 | Payer pause | "One tap pauses the spender. Revoke removes them entirely. Unused money stays the payer's." |
| 2:05 | Seller claim/exit | "The seller holds a balance they control — test dollars on-chain, not naira in a bank. Cash-out shows the amount received before they confirm; they bear their own cash-out fee, HouseRules adds none. Figures here are examples; payout is not live yet." |
| 2:20 | Proof page | "Every recorded payment and refusal carries a public receipt anyone can check. Example rows have no receipt and are never counted as proof. A receipt proves the rules held — not that naira landed in a bank." |
| 2:30 | Pricing / close | "The payer pays ₦1,500 a month for family. No percentage fee, ever. HouseRules — no cash, no accusation." |

Judge checks after the video: `/demo` guided flow, `/proof` explorer
links, `docs/SPIKE-EVIDENCE.md` + `docs/USDC-BYPASS-EVIDENCE.md`
hashes, `docs/GATE-STATUS.md` honest UNVERIFIED ledger.
