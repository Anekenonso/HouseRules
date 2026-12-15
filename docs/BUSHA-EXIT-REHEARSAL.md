# Busha exact-net exit rehearsal checklist

Purpose: prove (or refute) the seller exit claim before anyone is
recruited on bank payout. Until this passes, the only honest claim is
"sellers hold a claim balance"; ₦9,800 at ₦10,000 is a mock figure
and must not be recruited on. Seller bears their own exit fee;
HouseRules adds no percentage fee.

## Known / UNVERIFIED

- Doc-verified: Busha is the only direct Stellar-USDC→NGN candidate
  found; NGN withdrawal fee ₦107.50 (`docs/EXIT-QUOTE.md`).
- UNVERIFIED: Stellar USDC deposit (memo required?), sell spread,
  minimums, KYC tier needed, total exact net at ₦10,000.

## Rehearsal (Austin's verified account, dust first)

- [ ] Confirm Stellar USDC deposit address + memo requirement in-app;
      screenshot the deposit screen (no secrets in frame).
- [ ] Send dust Stellar USDC; record hash, arrival time, amount
      credited vs sent.
- [ ] Quote sell at ₦10,000-equivalent: record rate, spread vs
      reference rate, fees, exact NGN to receive — before confirming.
- [ ] Complete one small sell + NGN withdrawal to OPay/bank; record
      withdrawal fee, stamp duty if any, exact net landed, time.
- [ ] Record minimums/KYC limits that would strand a ₦1,500 balance.
- [ ] Write results into `docs/EXIT-QUOTE.md` with date; update the
      exact-net model or withdraw the figure.

## Pass bar

Exact net at ₦10,000 quotable before confirm and landed within the
quoted range. Anything else: sellers recruited on claim balance +
accumulate-only, bank payout labelled partner-pending.
