# Seller exit — exact-net quote research (gate pack C)

**Checked:** 2026-12-15; updated 2026-12-19. **Handoff:** §5.5, §7A
payout-honesty gate, §2A locked seller-bears-exit. **Status: interim
route proven.** Blink is the interim seller-exit route: on 2026-12-10
Austin completed 9 Stellar USDC → ₦13,015.97 in OPay, platform fee
₦132.03 + transfer fee ₦55.00 = ₦187.03 total, transaction hash
`da7873f7e903f8f5156694fd01eae3ff3fae5129e2499a4d3c39e211a0a5b2f2` (receipt screenshots, 2026-12-19).
That proves the route for Austin's own USDC; a HouseRules seller
cash-out remains to be recorded. Blink is the recommended
withdrawal app: the seller completes Blink's own setup inside
Blink and withdraws direct to their bank/OPay account. HouseRules
recommends Blink and does not manage or gate that setup.
Recommendation rule (Austin): any recommended withdrawal app must
have simple KYC — never recommend a hard-KYC app; the seller
does their own KYC in that app.
Palremit stays pending until Austin's account issue is sorted; Busha
(below) is the fallback. The mockup's ₦10,000 → ₦200 fee → ₦9,800
remains a **model figure** — never recruit on it; exact net is shown
before confirm and the seller bears the fee.

Locked rules this research must not break: seller bears her own chosen
cash-out fee; HouseRules adds **no** exit fee and **no percentage**
anywhere; revenue is payer subscription only (₦1,500 family / ₦5,000
SME anchors, themselves UNVERIFIED until prepayments). Exact net shown
before confirm, with quote expiry. Claim balance is dollars on-chain,
never "naira in your OPay". Partner instant-naira payout is phase two,
pending KYB — not this document's claim.

## What official docs prove today

### Busha — fallback direct Stellar-USDC → NGN candidate

| Fact | Value | Source (official) | Tier |
|---|---|---|---|
| USDC deposit/withdrawal | Yes / Yes | Busha Developer Documentation, "Supported Currencies", updated 2026-05-18 — https://docs.busha.io/guides/reference/supported-currencies | DOC-VERIFIED 2026-12-15 |
| USDC networks incl. Stellar | `USDC-XLM (XLM)` listed alongside BASE/ERC20/TRC20/SOL | Same page | DOC-VERIFIED |
| USDC ramp buy / ramp sell | **No / No** | Same page | DOC-VERIFIED — see trap below |
| NGN deposit / withdrawal / ramp | Yes / Yes / Yes / Yes | Same page | DOC-VERIFIED |
| NGN withdrawal fee (Nigeria) | **₦107.50, 7.5% VAT inclusive** | Busha Developer Documentation, "Fees", updated 2026-05-18 — https://docs.busha.io/overview/fees | DOC-VERIFIED |
| NGN deposit fee | ₦150 (not on seller exit path; do not charge it to her maths) | Same Fees page | DOC-VERIFIED |
| USDC (XLM) withdrawal fee **out of Busha** | 1 USDC | Same Fees page | DOC-VERIFIED — irrelevant to depositing in; relevant only if seller later sends USDC out of Busha |
| USDC→NGN sell rate / spread / trading fee | **Not published** on the Fees page (no buy/sell figure at all) | Absence on official Fees page | UNVERIFIED |
| Minimum sell / minimum deposit (USDC-XLM) | Not published on checked official pages | Absence | UNVERIFIED |
| KYC tiers / limits for sell + NGN withdrawal | Account + KYC required in general terms; tiers/limits not confirmed on checked official pages | Busha terms (staging copy surfaced in search — weak) | UNVERIFIED — verify in-app |
| ₦50 stamp duty above ₦9,999 | Reported by secondary sources citing a Busha FAQ; **not on the official Fees page fetched** | Secondary only | UNVERIFIED — confirm in rehearsal |
| Deposit memo requirement (Stellar) | Not confirmed on checked official pages | Absence | UNVERIFIED — dust-test first |
| OPay as withdrawal destination | NGN withdrawal is to bank rails; OPay-account acceptance not confirmed officially | Absence | UNVERIFIED — test with the actual destination type sellers use |

**The ramp-sell trap (read before recruiting sellers on exit):**
`USDC-XLM` deposit is supported but ramp-sell is flagged **No** for
USDC. That combination is consistent with: deposit USDC → hold USDC
balance → sell/convert inside the app at Busha's quoted price
(spread/fee unpublished) → NGN balance → withdraw ₦107.50. It is
**not** proof of a one-step "send USDC, receive naira" ramp, and the
conversion price — the largest unknown in the ₦160–260 model — is
exactly the unpublished part. Any seller-facing copy before rehearsal
must say "withdraw to your bank at the rate shown when you confirm",
never a fixed net.

### Quidax — not a direct route (official network list excludes Stellar USDC)

| Fact | Value | Source | Tier |
|---|---|---|---|
| USDC networks | BEP20, ERC20, TRC20, POLYGON, SOLANA — **no Stellar** | Quidax Support Centre, "What fees does Quidax charge?" — https://support.quidax.io/hc/en-us/articles/360016166012-What-fees-does-Quidax-charge | DOC-VERIFIED via official page snippet, 2026-12-15 |
| NGN withdrawal | ₦200 flat + ₦50 stamp duty at ₦10,000+ | Same page | DOC-VERIFIED (snippet) |
| USDC/NGN maker fee | 0.07% (order book; taker 0.1% general) | Same page | DOC-VERIFIED (snippet) |

Verdict: Quidax cannot receive the seller's Stellar USDC directly.
Routing via a network swap/bridge adds a custody step, a second fee,
and a wrong-network loss risk for a non-crypto seller. **Rejected for
Phase 1**; revisit only if Quidax adds Stellar USDC or a partner
absorbs the hop under KYB (phase two).

### Yellow Card — no retail seller route established

Secondary reporting (Dec 2026) says Yellow Card closed its retail app
and focuses on business/Global Accounts with unpublished, volume-based
pricing. No official page checked in this pack confirms a retail
Stellar-USDC → NGN sell path, fee, or minimum. **UNVERIFIED; not a
Phase 1 seller route.** A business-account route would also break the
"seller installs nothing, no KYB for small payments" constraint.

### Keep / own-wallet exits (always available, no venue needed)

Seller may keep dollars in claim balance, accumulate longer, or send
USDC to her own existing wallet (fee-bumped by relayer so 0 XLM still
works; network fee is sponsor-borne, not principal). These need no
KYC and no quote, and must be presented as real choices next to
withdraw — not as consolation options.

## Exact-net formula (implemented: `computeExactNet` in `src/lib/seller/claim.ts`)

```
grossNgn      = grossUsdc × quotedNgnPerUsdc        (venue quote, after spread/venue fee)
totalCostsNgn = withdrawalFeeNgn + stampDutyNgn + otherCostsNgn
exactNetNgn   = grossNgn − totalCostsNgn             ← the big number before confirm
houseRulesFee = ₦0                                    (always; no percentage, ever)
```

Rules enforced in code and required in UI:
- `quotedNgnPerUsdc = null` (no live venue quote) → **refuse to show a
  net**. No estimate dressed as exact. This is the §7A kill criterion
  in code form.
- Expired quote → refuse, re-quote. Quote timestamp + expiry on screen.
- Every cost itemised on the confirm screen: gross $, rate, gross ₦,
  each fee, exact net, destination (bank/OPay name + last digits),
  expected timing labelled as venue-stated, not guaranteed.
- Net ≤ 0 → "fees would take this whole amount; keep accumulating or
  send to your own wallet" (`exitGuidance`: below ₦10,000-equivalent
  label accumulate-first; flat fees strand small balances, §5.5).
- After exit: archive venue receipt + on-chain send hash + bank credit
  evidence (seller-consented) as separate proof fields. The hash
  proves USDC left the claim address; it does **not** prove naira
  landed — only the bank credit does (§0 proof honesty).

## What the ₦160–260 model actually implies (arithmetic, not evidence)

At ₦10,000 gross: published Busha NGN withdrawal ₦107.50 is the only
DOC-VERIFIED component. The model therefore implicitly assumes
spread/trading cost + any stamp duty + any other cost totals
₦52.50–₦152.50 (≈0.5–1.5% of gross). That is plausible-sized but
**unproven**: if stamp duty ₦50 applies, the low end leaves ~₦2.50
for all spread — effectively zero-spread, which no venue should be
assumed to offer. Treat ₦160 as optimistic until rehearsal; recruit
sellers on "exact amount shown before you confirm, fee is yours,
HouseRules adds nothing", not on ₦9,800.

## LIVE-UNVERIFIED register — Austin account rehearsal required

Austin TODO (handoff §12: "Complete live exact-net exit rehearsal with
a real verified venue account before any bank-payout claim"). Nobody
else can do this; agents must not create venue accounts or handle his
credentials/KYC.

Rehearsal script (record every field; ~₦10,000 scale, Austin's funds,
labelled rehearsal/demo, never a tester row):
1. Verified Busha account in Austin's name; note KYC tier reached,
   documents asked, time taken. This is the seller's future KYC burden
   — if it is heavy, recruit already-verified sellers or say so plainly.
2. In-app: get USDC (XLM network) deposit address; record whether a
   memo is required and the exact warning copy. Screenshot.
3. Dust first: send a small Stellar USDC amount from a claim-style
   address; record arrival time, credited amount (any deposit fee?),
   minimum-deposit behaviour.
4. Accumulate/send to ~₦10,000-equivalent; open sell/convert; record
   quoted rate, implied spread vs a named reference rate at that
   minute, any fee line, minimum sell, quote expiry behaviour.
5. Confirm sell; record NGN credited vs quote (exact match? rounding?).
6. Withdraw to bank **and**, separately if possible, to OPay; record
   fee charged (₦107.50?), stamp duty (₦50?), timing, destination
   acceptance/rejection, name-match requirements.
7. Compute all-in cost vs ₦10,000 gross; compare to ₦160–260 model;
   update this doc + §13 register with LIVE-VERIFIED figures or a
   downgraded claim. Archive receipts/hashes with timestamps.
8. Failure probes: wrong-memo behaviour (only if dust-sized and
   recoverable — otherwise ask support in writing), sell below
   minimum, withdrawal below minimum, weekend timing.

Pass: live quote obtained, completed exit nets within the shown exact
net (± rounding stated), all-in cost measured. Kill/downgrade (§7A):
exact net cannot be quoted in-app before confirm, or sellers were
recruited on bank payout that rehearsal disproves → exit claim drops
to claim-balance + keep/own-wallet, sellers told plainly, Austin
decides scope.

## Sources

- Busha Developer Documentation — Supported Currencies:
  https://docs.busha.io/guides/reference/supported-currencies
  (page updated 2026-05-18; fetched 2026-12-15)
- Busha Developer Documentation — Fees:
  https://docs.busha.io/overview/fees
  (page updated 2026-05-18; fetched 2026-12-15)
- Quidax Support Centre — What fees does Quidax charge?:
  https://support.quidax.io/hc/en-us/articles/360016166012-What-fees-does-Quidax-charge
  (official page, search snippet checked 2026-12-15)
- Handoff §5.5/§7A/§2A (model + locked decisions, 2026-12-14).
- Secondary sources were used only to flag stamp-duty/Yellow-Card
  items as UNVERIFIED; no secondary figure is presented as fact above.
